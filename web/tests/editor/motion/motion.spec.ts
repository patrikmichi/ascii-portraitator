/** The Animation section, playback and animated export in the editor. */
import { readFile } from 'node:fs/promises'
import AxeBuilder from '@axe-core/playwright'
import { expect as baseExpect, test, type Page } from '@playwright/test'
import type {} from './harness'

// Software WebGL draws slowly, and the gallery draws beside the preview.
const expect = baseExpect.configure({ timeout: 90_000 })

test.beforeEach(({ page }) =>
  page.addInitScript(() => {
    if (!localStorage.getItem('portraitator-cutout')) localStorage.setItem('portraitator-cutout', 'off')
  }),
)

const artwork = (page: Page) => page.getByTestId('artwork')
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const dialog = (page: Page) => page.getByRole('dialog')
const track = (page: Page) => page.getByRole('slider', { name: 'Time' })
const motion = (page: Page, name: string) => page.getByRole('radiogroup', { name: 'Ready-made motions' }).getByRole('radio', { name, exact: true })
const moving = (page: Page, name: string) => page.getByRole('list', { name: 'Moving effects' }).getByRole('switch', { name, exact: true })
const animation = (page: Page) => page.getByRole('tab', { name: 'Animation' }).click()
const frame = async (page: Page) => Number(await track(page).inputValue())
const phase = (page: Page) => artwork(page).getAttribute('data-phase')
const pixels = (page: Page) => artwork(page).evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL())

async function settled(page: Page) {
  await expect(artwork(page)).toBeVisible()
  await expect(artwork(page)).toHaveAttribute('aria-busy', 'false')
}

async function open(page: Page) {
  await page.goto('/')
  await settled(page)
  await button(page, 'Close').click()
  await animation(page)
}

/** Stands the motion at a frame and waits for its picture. */
async function seek(page: Page, index: number, seconds = 3) {
  await track(page).fill(String(index))
  await expect(artwork(page)).toHaveAttribute('data-phase', String(index / (seconds * 24)))
  await settled(page)
}

async function download(page: Page) {
  const [file] = await Promise.all([page.waitForEvent('download', { timeout: 180_000 }), dialog(page).getByRole('button', { name: 'Download' }).click()])
  return { name: file.suggestedFilename(), data: await readFile(await file.path()) }
}

const dataUrl = (type: string, data: Buffer) => `data:${type};base64,${data.toString('base64')}`

/** Reads a file back and compares one of its frames with a picture, on a page of its own. */
async function against(page: Page, file: string, index: number, picture: string) {
  const reader = await page.context().newPage()
  await reader.goto('/tests/editor/motion/harness.html')
  await reader.waitForFunction(() => window.animation !== undefined)
  const found = await reader.evaluate(([file, index, picture]) => window.animation.frameAgainst(file, index, picture), [file, index, picture] as const)
  await reader.close()
  return found
}

async function axe(page: Page) {
  const { violations } = await new AxeBuilder({ page }).analyze()
  return violations
    .filter(({ impact }) => impact === 'serious' || impact === 'critical')
    .map(({ id, nodes }) => `${id}: ${nodes.map((each) => each.target.join(' ')).join(', ')}`)
}

test('takes a new visitor from the sample to a moving MP4 with one ready-made motion', async ({ page }) => {
  await open(page)
  await expect(track(page)).toHaveCount(0)
  await motion(page, 'Shimmering ASCII').click()
  await expect(motion(page, 'Shimmering ASCII')).toBeChecked()
  await expect(button(page, 'Pause')).toBeVisible()
  await button(page, 'Export').click()
  await expect(dialog(page).getByRole('button', { name: 'MP4', exact: true })).toHaveAttribute('aria-pressed', 'true')
  const file = await download(page)
  expect(file.name).toMatch(/\.mp4$/)
  const video = dataUrl('video/mp4', file.data)
  const found = await against(page, video, 0, await pixels(page))
  expect([found.frames, Math.round(found.seconds)]).toEqual([72, 3])
  // Its frames differ from one another.
  await button(page, 'Close').first().click()
  await seek(page, 0)
  const first = await pixels(page)
  await seek(page, 17)
  expect(await pixels(page)).not.toBe(first)
})

for (const [format, type, name] of [
  ['MP4', 'video/mp4', 'Shimmering ASCII'],
  ['WebM', 'video/webm', 'Code rain'],
] as const) {
  test(`exports to ${format} the frame of the paused preview, at the same time and size`, async ({ page }) => {
    // A preview drawn larger is kept when the window shrinks, so the window starts below the size.
    await page.setViewportSize({ width: 1900, height: 1500 })
    await open(page)
    await motion(page, name).click()
    await button(page, 'Pause').click()
    await seek(page, 30)
    // The preview is drawn for the screen, so the window is sized until it has the export's pixels.
    const longest = () => artwork(page).evaluate((canvas: HTMLCanvasElement) => Math.max(canvas.width, canvas.height))
    for (let attempt = 0; attempt < 8 && (await longest()) !== 1280; attempt++) {
      const size = page.viewportSize()!
      await page.setViewportSize({ width: size.width + (1280 - (await longest())), height: size.height })
      await page.waitForTimeout(500)
      await settled(page)
    }
    expect(await longest()).toBe(1280)
    const shown = await pixels(page)
    await button(page, 'Export').click()
    await dialog(page).getByRole('button', { name: format, exact: true }).click()
    const file = dataUrl(type, (await download(page)).data)
    const same = await against(page, file, 30, shown)
    console.log(`${name} ${format}: difference from the paused preview ${same.difference.toFixed(2)} of 255`)
    expect([same.width, same.height]).toEqual(same.shown.map((side) => side - (side % 2)))
    expect(same.difference).toBeLessThanOrEqual(8)
    // Another moment is another picture, so the comparison can tell them apart.
    expect((await against(page, file, 47, shown)).difference).toBeGreaterThan(same.difference + 1)
  })
}

test('writes a GIF of the loop, and a picture file holds the frame on screen', async ({ page }) => {
  await open(page)
  await motion(page, 'Appearing Braille').click()
  await button(page, 'Pause').click()
  await seek(page, 40, 4)
  await button(page, 'Export').click()
  await dialog(page).getByRole('button', { name: 'PNG', exact: true }).click()
  const picture = (await download(page)).data
  await button(page, 'Close').first().click()
  await seek(page, 2, 4)
  await button(page, 'Export').click()
  await dialog(page).getByRole('button', { name: 'PNG', exact: true }).click()
  expect((await download(page)).data.equals(picture)).toBe(false)

  await dialog(page).getByRole('button', { name: 'GIF', exact: true }).click()
  const gif = await download(page)
  expect(gif.name).toMatch(/\.gif$/)
  expect(gif.data.toString('latin1', 0, 6)).toBe('GIF89a')
})

test('gives up an export that is canceled, and names the background of a video that has none', async ({ page }) => {
  // A background is offered only for a photo that is cut out, which the sample is without a model.
  await page.addInitScript(() => localStorage.setItem('portraitator-cutout', 'on'))
  await open(page)
  await motion(page, 'Shimmering ASCII').click()
  await page.getByRole('tab', { name: /^Layers/ }).click()
  await page.getByRole('list', { name: 'Layers' }).getByRole('button', { name: /^Background/ }).click()
  await page.getByRole('combobox', { name: 'Mode', exact: true }).click()
  await page.getByRole('option', { name: 'Transparent', exact: true }).click()
  let downloads = 0
  page.on('download', () => downloads++)
  await button(page, 'Export').click()
  await expect(dialog(page)).toContainText('MP4 and WebM have no transparency')
  await dialog(page).getByRole('button', { name: 'Download' }).click()
  await expect(dialog(page).getByRole('progressbar', { name: 'Export' })).toBeVisible()
  await expect(dialog(page)).toContainText(/Frame \d+ of 72/)
  await dialog(page).getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog(page).getByRole('progressbar')).toHaveCount(0)
  await page.waitForTimeout(3000)
  expect(downloads).toBe(0)
})

test('keeps the motion through other looks, undo, copied looks, projects and a reload', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await open(page)
  await motion(page, 'Shimmering ASCII').click()
  await expect(moving(page, 'Shimmer')).toBeChecked()

  // A look without a motion leaves the motion on.
  await page.getByRole('radio', { name: 'Braille cyan', exact: true }).click()
  await expect(moving(page, 'Shimmer')).toBeChecked()
  await expect(track(page)).toBeVisible()

  await motion(page, 'None').click()
  await expect(moving(page, 'Shimmer')).not.toBeChecked()
  await expect(track(page)).toHaveCount(0)
  await button(page, 'Undo').click()
  await expect(moving(page, 'Shimmer')).toBeChecked()

  const length = page.getByRole('textbox', { name: 'Loop length value' })
  await length.fill('5')
  await length.press('Enter')
  await expect(track(page)).toHaveAttribute('max', '119')

  await page.getByRole('button', { name: 'Main menu' }).click()
  await page.getByRole('menuitem', { name: 'Copy settings' }).click()
  const copied = () => page.evaluate(() => navigator.clipboard.readText())
  await expect.poll(async () => JSON.parse((await copied()) || '{}').motion).toMatchObject({ seconds: 5, effects: [{ id: 'shimmer' }] })
  const look = await copied()

  await page.getByRole('button', { name: 'Main menu' }).click()
  const [project] = await Promise.all([page.waitForEvent('download'), page.getByRole('menuitem', { name: 'Save project' }).click()])
  const saved = await project.path()

  await motion(page, 'None').click()
  await page.getByRole('button', { name: 'Main menu' }).click()
  await page.getByRole('menuitem', { name: 'Import look' }).click()
  await dialog(page).getByRole('textbox', { name: 'Look to import' }).fill(look)
  await dialog(page).getByRole('button', { name: 'Import look' }).click()
  await expect(moving(page, 'Shimmer')).toBeChecked()

  await motion(page, 'None').click()
  await page.getByLabel('Project file').setInputFiles({ name: 'work.portraitator', mimeType: 'application/json', buffer: await readFile(saved) })
  await animation(page)
  await expect(moving(page, 'Shimmer')).toBeChecked()
  await expect(length).toHaveValue('5')

  // The kept work brings it back, standing still until asked to play.
  await page.waitForTimeout(1500)
  await page.reload()
  await settled(page)
  await animation(page)
  await expect(moving(page, 'Shimmer')).toBeChecked()
  await expect(button(page, 'Play')).toBeVisible()
  expect(await phase(page)).toBe('')
})

test('plays at its own speed, writes nothing meanwhile, and stops for a crop', async ({ page }) => {
  await page.addInitScript(() => {
    const puts: string[] = []
    const put = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function (value, key) {
      puts.push(String(key))
      return put.call(this, value, key)
    }
    Object.assign(window, { puts })
  })
  await open(page)
  await motion(page, 'Shimmering ASCII').click()
  await expect.poll(() => phase(page)).not.toBe('')
  await page.waitForTimeout(1000)
  const puts = () => page.evaluate(() => (window as unknown as { puts: string[] }).puts.length)
  const written = await puts()

  const speed = await page.evaluate(async () => {
    const track = document.querySelector<HTMLInputElement>('input[aria-label="Time"]')!
    const canvas = document.querySelector<HTMLCanvasElement>('[data-testid="artwork"]')!
    const read = () => new Promise<[number, number]>((done) => requestAnimationFrame(() => done([Number(track.value), performance.now()])))
    const [from, started] = await read()
    const drawn = new Set<string>()
    let behind = 0
    let shown = { phase: canvas.dataset.phase, since: performance.now() }
    let longest = 0
    for (let i = 0; i < 20; i++) {
      await new Promise((resolve) => setTimeout(resolve, 100))
      const now = performance.now()
      longest = Math.max(longest, now - shown.since)
      if (canvas.dataset.phase !== shown.phase) shown = { phase: canvas.dataset.phase, since: now }
      drawn.add(canvas.dataset.phase!)
      // Frames from the picture on screen to the time, around the loop.
      behind = Math.max(behind, (Number(track.value) - Number(canvas.dataset.phase) * 72 + 72) % 72)
    }
    const [to, ended] = await read()
    const expected = ((ended - started) / 1000) * 24
    return { off: Math.abs(((to - from - expected) % 72 + 108) % 72 - 36), drawn: drawn.size, behind, longest: (longest / 1000) * 24 }
  })
  // The time follows the clock, however long a frame takes to draw.
  expect(speed.off).toBeLessThanOrEqual(3)
  expect(speed.drawn).toBeGreaterThan(3)
  // A late picture is of a moment just past: what it missed is passed over, not queued. It is as old
  // as its own drawing took when it appears, and stays for as long as the next one takes.
  expect(speed.behind).toBeLessThanOrEqual(Math.max(24, 2 * speed.longest))
  await expect(artwork(page)).toHaveAttribute('aria-busy', 'false')
  expect(await puts()).toBe(written)

  await button(page, 'Crop').click()
  await expect(track(page)).toHaveCount(0)
  await button(page, 'Done').click()
  await expect(button(page, 'Play')).toBeVisible()
})

test('plays and pauses with Space, and steps a frame with the arrow keys', async ({ page }) => {
  await open(page)
  await motion(page, 'Shimmering ASCII').click()
  await page.getByRole('banner').locator('svg').first().click()
  await page.keyboard.press('Space')
  await expect(button(page, 'Play')).toBeVisible()
  await page.keyboard.press('Space')
  await expect(button(page, 'Pause')).toBeVisible()

  await track(page).focus()
  await page.keyboard.press('ArrowRight')
  await expect(button(page, 'Play')).toBeVisible()
  const at = await frame(page)
  await page.keyboard.press('ArrowRight')
  await expect.poll(() => frame(page)).toBe(at + 1)
  await expect(artwork(page)).toHaveAttribute('data-phase', String((at + 1) / 72))

  // On a button the key is the button's own.
  await button(page, 'Play').focus()
  await page.keyboard.press('Space')
  await expect(button(page, 'Pause')).toBeVisible()
})

test('plays nothing by itself with reduced motion, and passes axe in both themes', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await open(page)
  await motion(page, 'Shimmering ASCII').hover()
  await motion(page, 'Shimmering ASCII').click()
  await expect(button(page, 'Play')).toBeVisible()
  await settled(page)
  const before = await pixels(page)
  await page.waitForTimeout(1500)
  expect(await pixels(page)).toBe(before)
  await expect(page.locator('canvas[data-motion]:visible')).toHaveCount(0)
  await moving(page, 'Grain').click()
  await expect(button(page, 'Play')).toBeVisible()

  for (const theme of ['dark', 'light']) {
    if (theme === 'light') await button(page, 'Switch to light theme').click()
    expect(await axe(page), theme).toEqual([])
    await button(page, 'Export').click()
    await expect(dialog(page).getByRole('button', { name: 'Download' })).toBeEnabled()
    expect(await axe(page), `${theme} export`).toEqual([])
    await page.keyboard.press('Escape')
    await expect(dialog(page)).toBeHidden()
  }
})

test('moves a ready-made preview while it is pointed at or focused', async ({ page }) => {
  await open(page)
  const preview = page.locator('canvas[data-motion="m-shimmer"]')
  await expect(preview).toBeHidden()
  await motion(page, 'Shimmering ASCII').hover()
  await expect(preview).toBeVisible()
  const first = await preview.evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL())
  await expect.poll(() => preview.evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL())).not.toBe(first)
  await page.mouse.move(0, 0)
  await expect(preview).toBeHidden()
  await motion(page, 'None').focus()
  await page.keyboard.press('Tab')
  await motion(page, 'Shimmering ASCII').focus()
  await expect(preview).toBeVisible()
})

test('fits a phone, where the settings of every moving effect can be reached', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  await open(page)
  await motion(page, 'Shimmering ASCII').click()
  await expect(track(page)).toBeInViewport()
  await expect(button(page, 'Export')).toBeInViewport()
  await moving(page, 'Wave').scrollIntoViewIfNeeded()
  await moving(page, 'Wave').click()
  await expect(moving(page, 'Wave')).toBeChecked()
  for (const name of await page.getByRole('tab').all()) await expect(name).toBeInViewport()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
})

test('gives each branch of Flow its own motion, played without a spinner', async ({ page }) => {
  await open(page)
  await button(page, 'Flow').click()
  const output = (branch: number) => page.locator(`.react-flow__node[aria-label="Output, branch ${branch}"]`)
  const preview = (branch: number) => page.getByRole('img', { name: `Preview, Branch ${branch}` })
  const shown = (branch: number) => preview(branch).evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL())
  await expect(preview(1)).toBeVisible()
  await button(page, 'Add node').click()
  await page.getByRole('menuitem', { name: 'New branch', exact: true }).hover()
  await page.getByRole('menuitem', { name: 'Print', exact: true }).hover()
  await page.getByRole('menuitem', { name: 'Halftone dots', exact: true }).click()
  await expect(preview(2)).toBeVisible()
  await expect(output(2).getByTestId('preview')).toHaveAttribute('aria-busy', 'false')
  const other = await shown(2)

  await output(1).getByRole('button', { name: 'Motion' }).click()
  await output(1).getByRole('combobox', { name: 'Ready-made' }).click()
  await page.getByRole('option', { name: 'Shimmering ASCII', exact: true }).click()
  await expect(button(page, 'Pause')).toBeVisible()
  await expect(output(1).getByRole('switch', { name: 'Shimmer' })).toBeChecked()
  const first = await shown(1)
  await expect.poll(() => shown(1)).not.toBe(first)
  const busy = await output(1).getByTestId('preview').evaluate(async (box) => {
    let busy = 0
    for (let i = 0; i < 20; i++) {
      await new Promise((resolve) => setTimeout(resolve, 50))
      if (box.getAttribute('aria-busy') === 'true') busy++
    }
    return busy
  })
  expect(busy).toBe(0)
  expect(await shown(2)).toBe(other)

  await output(1).getByRole('button', { name: 'Motion' }).click()
  await button(page, 'Fit').click()
  await output(2).getByRole('button', { name: 'Motion' }).click()
  await expect(output(2).getByRole('switch', { name: 'Shimmer' })).not.toBeChecked()
})
