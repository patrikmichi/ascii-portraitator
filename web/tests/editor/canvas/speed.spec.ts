import { expect, test, type Page } from '@playwright/test'
import type {} from './harness'

/** No task of the page may last longer than this while a slider is dragged, as for the editor. */
const limit = process.env.CI ? 100 : 50

// Times say something only about the machine and the build they are taken on, so they are asked for by name.
test.skip(!process.env.SPEED, 'run with SPEED=1, against a production build of the harness')

const drawn = (page: Page) => expect(page.locator('[data-testid="preview"][aria-busy="true"]')).toHaveCount(0, { timeout: 120_000 })

interface Measured {
  longest: number
  /** From letting the slider go until the shown node's picture is there, and until all are, in ms. */
  shown: number
  all: number
}

/** Drags the first slider of a node's settings, and tells what the page did meanwhile. */
async function measure(page: Page, start: string, name: string, shown: string): Promise<Measured> {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(`/tests/editor/canvas/harness.html?start=${start}`)
  await expect(page.getByRole('img', { name: 'Preview of Photo' })).toBeAttached({ timeout: 120_000 })
  await drawn(page)
  await page.locator(`.react-flow__node[aria-label="${name}"]`).getByRole('heading').click()
  await drawn(page)
  const track = (await page.getByRole('complementary').locator('[data-slot="slider"]').first().boundingBox())!
  await page.evaluate((shown) => {
    const seen = { longest: 0, released: 0, shown: 0, all: 0 }
    new PerformanceObserver((list) => {
      for (const { duration } of list.getEntries()) seen.longest = Math.max(seen.longest, duration)
    }).observe({ entryTypes: ['longtask'] })
    const card = document.querySelector(`.react-flow__node[aria-label="${shown}"]`)!
    // Looked at every frame, since what was asked for last may be drawn before the slider is let go.
    const look = () => {
      const now = performance.now() - seen.released
      if (!seen.shown && !card.querySelector('[aria-busy="true"]')) seen.shown = now
      if (!seen.all && !document.querySelector('[aria-busy="true"]')) seen.all = now
      if (!seen.shown || !seen.all) requestAnimationFrame(look)
    }
    window.addEventListener(
      'pointerup',
      () => {
        seen.released = performance.now()
        // A frame later, when the last move has asked for its pictures.
        requestAnimationFrame(() => requestAnimationFrame(look))
      },
      { capture: true, once: true },
    )
    Object.assign(window, { seen })
  }, shown)
  const y = track.y + track.height / 2
  await page.mouse.move(track.x + track.width * 0.3, y)
  await page.mouse.down()
  // A move a frame, for about two seconds.
  for (let i = 0; i <= 120; i++) {
    await page.mouse.move(track.x + track.width * (0.3 + (0.5 * i) / 120), y)
    await page.waitForTimeout(16)
  }
  await page.mouse.up()
  await page.waitForFunction(() => (window as unknown as { seen: { all: number } }).seen.all > 0, undefined, { timeout: 120_000 })
  return page.evaluate(() => (window as unknown as { seen: Measured }).seen)
}

const cases = [
  ['twenty nodes, the last effect', 'twenty', 'Effect CRT screen', 'Export'],
  ['twenty nodes, upstream of a style that reads a drawn picture', 'twenty', 'Style Halftone dots', 'Export'],
  ['forty nodes, one branch of four', 'forty', 'Style ASCII 1', 'Export'],
] as const

for (const [what, start, name, shown] of cases) {
  test(`has no long task while a slider is dragged: ${what}`, async ({ page }) => {
    const { longest, ...follow } = await measure(page, start, name, shown)
    console.log(`speed\t${what}\tlongest task ${Math.round(longest)} ms\tshown after ${Math.round(follow.shown)} ms\tall after ${Math.round(follow.all)} ms`)
    expect(longest).toBeLessThan(limit)
  })
}
