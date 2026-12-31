/**
 * What keeps the editor quick, checked on a production build. Apart from the longest task, none
 * of it depends on how fast the machine is.
 */
import { expect as baseExpect, test, type Browser, type Locator, type Page } from '@playwright/test'
import { fileURLToPath } from 'node:url'
import { build, preview, type PreviewServer } from 'vite'
import { measured, onWindowsRunner } from './trace'

// Software WebGL draws slowly, and the gallery draws beside the preview.
const expect = baseExpect.configure({ timeout: 60_000 })

const root = fileURLToPath(new URL('../..', import.meta.url))
const outDir = fileURLToPath(new URL('../../node_modules/.cache/speed-build', import.meta.url))
/**
 * The longest task in ms. A task is noted from 50 on, and none is where the editor is developed or
 * on the hosted machines. Those share their cores, so there one pause may reach the 100 within which
 * an answer still feels immediate. Each run prints what it measured.
 */
const limit = process.env.CI ? 100 : 50
let server: PreviewServer
let address: string

test.beforeAll(async () => {
  await build({ root, logLevel: 'warn', build: { outDir, emptyOutDir: true } })
  server = await preview({ root, logLevel: 'warn', build: { outDir }, preview: { host: '127.0.0.1', port: 5198 } })
  address = server.resolvedUrls!.local[0]!
})
test.afterAll(() => server.close())

const artwork = (page: Page) => page.getByTestId('artwork')
const still = (page: Page) => expect.poll(() => page.evaluate(() => document.getAnimations().length)).toBe(0)

/** The editor on its sample, once it has nothing left to draw or to move. */
async function open(page: Page) {
  await page.goto(address)
  await expect(artwork(page)).toBeVisible()
  await expect(artwork(page)).toHaveAttribute('aria-busy', 'false')
  // Each look pulses until its preview is drawn, one after another, which a small machine takes long over.
  await expect(page.locator('[data-slot="skeleton"]')).toHaveCount(0, { timeout: 180_000 })
  await still(page)
}

/** Runs `what`, prints the longest task of the page meanwhile, and holds it to the limit. */
async function judge(browser: Browser, page: Page, action: string, what: () => Promise<unknown>) {
  const task = await measured(browser, page, what)
  console.log(`longest task, ms, ${action}`, task.longest)
  if (onWindowsRunner) console.log(`its whole length, ms, ${action}`, task.whole)
  if (task.told.length) console.log(task.told.slice(0, 8).join('\n'))
  expect(task.longest, action).toBeLessThan(limit)
}

/** Drags a slider across a good part of its track; `held` and `arrived` run while it is still held. */
async function drag(page: Page, held = async () => {}, arrived = async () => {}) {
  const track = (await page.locator('[data-slot="slider-track"]').first().boundingBox())!
  const y = track.y + track.height / 2
  await page.mouse.move(track.x + track.width * 0.2, y)
  await page.mouse.down()
  await held()
  for (let step = 1; step <= 40; step++) await page.mouse.move(track.x + track.width * (0.2 + step / 60), y)
  await expect(artwork(page)).toHaveAttribute('aria-busy', 'false')
  await arrived()
  await page.mouse.up()
}

const graph = (page: Page) => page.getByTestId('curve-graph')

/** Switches the curves on and waits for their graph, its histogram and the picture. */
async function openCurves(page: Page) {
  await page.getByRole('tab', { name: /^Effects/ }).click()
  await page.getByRole('switch', { name: 'Curves' }).click()
  await expect(page.getByTestId('histogram')).toBeAttached()
  await expect(artwork(page)).toHaveAttribute('aria-busy', 'false')
  await graph(page).scrollIntoViewIfNeeded()
  await still(page)
}

/** Takes the curve in the middle and bends it up and down; `held` and `arrived` run while it is held. */
async function bend(page: Page, held = async () => {}, arrived = async () => {}) {
  const box = (await graph(page).boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await held()
  for (let step = 1; step <= 40; step++) await page.mouse.move(box.x + box.width / 2, box.y + box.height * (0.5 - Math.sin(step / 6) / 4))
  await expect(artwork(page)).toHaveAttribute('aria-busy', 'false')
  await arrived()
  await page.mouse.up()
}

const chooseLook = (page: Page) => page.getByRole('radio', { name: 'Braille cyan', exact: true }).click()

test('draws nothing with WebGL in the page while a slider is dragged or a look is chosen', async ({ page }) => {
  await page.addInitScript(() => {
    const calls: string[] = []
    Object.assign(window, { calls })
    const prototype = WebGL2RenderingContext.prototype as unknown as Record<string, (...args: unknown[]) => unknown>
    for (const name of ['drawArrays', 'drawElements', 'readPixels']) {
      const real = prototype[name]!
      prototype[name] = function (this: unknown, ...args) {
        calls.push(name)
        return real.apply(this, args)
      }
    }
  })
  await open(page)
  const calls = () => page.evaluate(() => (window as unknown as { calls: string[] }).calls.splice(0))
  await calls()
  const before = await artwork(page).evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL())
  await drag(page)
  await chooseLook(page)
  await expect(artwork(page)).toHaveAttribute('aria-busy', 'false')
  // Both did change the picture.
  expect(await artwork(page).evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL())).not.toBe(before)
  expect(await calls()).toEqual([])
})

interface Fiber {
  tag: number
  child: Fiber | null
  sibling: Fiber | null
  alternate: Fiber | null
  memoizedProps: unknown
  stateNode: Element
}

/** Notes every element React renders again, as its developer tools would be told of them. */
const noteRenders = (page: Page) =>
  page.addInitScript(() => {
    const rendered = new Set<Element>()
    const element = 5
    const walk = (first: Fiber | null) => {
      for (let fiber = first; fiber; fiber = fiber.sibling) {
        const before = fiber.alternate
        if (fiber.tag === element && fiber.memoizedProps !== before?.memoizedProps) rendered.add(fiber.stateNode)
        // Children left as they were have not been rendered.
        if (!before || fiber.child !== before.child) walk(fiber.child)
      }
    }
    Object.assign(window, {
      rendered,
      __REACT_DEVTOOLS_GLOBAL_HOOK__: {
        supportsFiber: true,
        inject: () => 1,
        onCommitFiberRoot: (_: number, root: { current: Fiber }) => walk(root.current.child),
        onCommitFiberUnmount: () => {},
        onPostCommitFiberRoot: () => {},
        checkDCE: () => {},
      },
    })
  })

test('renders no look card and no other setting while a slider is dragged', async ({ page }) => {
  await noteRenders(page)
  await open(page)
  let found = { dragged: 0, others: ['not looked'] }
  await drag(
    page,
    async () => {
      // The first move of a drag also offers Undo and Reset; what follows is the drag itself.
      const track = (await page.locator('[data-slot="slider-track"]').first().boundingBox())!
      await page.mouse.move(track.x + track.width * 0.21, track.y + track.height / 2)
      await expect(page.getByRole('button', { name: 'Undo' })).toBeEnabled()
      await expect(artwork(page)).toHaveAttribute('aria-busy', 'false')
      await page.evaluate(() => (window as unknown as { rendered: Set<Element> }).rendered.clear())
    },
    async () => {
      found = await page.evaluate(() => {
        const rendered = (window as unknown as { rendered: Set<Element> }).rendered
        const panel = document.querySelector('[aria-label="Settings"]')!
        const row = panel.querySelector('[data-slot="slider"]')!.parentElement!
        // The top bar, every look card and every control of the other settings.
        const others = [
          ...document.querySelectorAll('header, header *, [aria-label="Looks"] [role="radio"], [aria-label="Looks"] [role="radio"] *'),
          ...[...panel.querySelectorAll('button, input, [role="slider"], [role="switch"], [role="combobox"]')].filter((each) => !row.contains(each)),
        ]
        return {
          dragged: [...rendered].filter((each) => row.contains(each)).length,
          others: others.filter((each) => rendered.has(each)).map((each) => each.outerHTML.slice(0, 120)),
        }
      })
    },
  )
  // The hook does see renders.
  expect(found.dragged).toBeGreaterThan(0)
  expect(found.others).toEqual([])
})

test('renders no look card and no other setting while a curve is bent', async ({ page }) => {
  await noteRenders(page)
  await open(page)
  await openCurves(page)
  let others = ['not looked']
  await bend(
    page,
    async () => {
      // The press adds the point, which also offers Undo; what follows is the drag itself.
      await expect(page.getByRole('button', { name: 'Undo' })).toBeEnabled()
      await expect(artwork(page)).toHaveAttribute('aria-busy', 'false')
      await page.evaluate(() => (window as unknown as { rendered: Set<Element> }).rendered.clear())
    },
    async () => {
      others = await page.evaluate(() => {
        const rendered = (window as unknown as { rendered: Set<Element> }).rendered
        const row = document.querySelector('[data-testid="curve-graph"]')!.closest('li')!
        return [
          ...document.querySelectorAll('header, header *, [aria-label="Looks"] [role="radio"], [aria-label="Looks"] [role="radio"] *'),
          ...[...document.querySelectorAll('[aria-label="Settings"] :is(button, input, [role="slider"], [role="switch"], [role="combobox"])')].filter((each) => !row.contains(each)),
        ]
          .filter((each) => rendered.has(each))
          .map((each) => each.outerHTML.slice(0, 120))
      })
    },
  )
  expect(others).toEqual([])
})

/**
 * Presses as a mouse does and reads what moves in the same round trip, before any of it is over:
 * the animated properties.
 */
const moved = (control: Locator) =>
  control.evaluate(async (element: HTMLElement) => {
    const held = { bubbles: true, detail: 1, button: 0 }
    for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup']) {
      element.dispatchEvent(new (type.startsWith('pointer') ? PointerEvent : MouseEvent)(type, held))
    }
    element.dispatchEvent(new PointerEvent('click', { ...held, pointerType: 'mouse' }))
    await new Promise(requestAnimationFrame)
    const timing = ['offset', 'computedOffset', 'easing', 'composite']
    const animated = document.getAnimations().flatMap((each) => (each.effect as KeyframeEffect).getKeyframes().flatMap(Object.keys))
    return [...new Set(animated)].filter((property) => !timing.includes(property))
  })

// `filter` is the menus' blur of nothing, which the compositor runs as it does the rest.
const cheap = /^(transform(Origin)?|translate|scale|rotate|opacity|filter|visibility|.*[cC]olor)$/

test('moves panels, switches, revealed settings and menus by transform, opacity and color alone', async ({ page }) => {
  await open(page)
  await page.getByRole('tab', { name: /^Effects/ }).click()
  const controls = [
    page.getByRole('button', { name: 'Hide looks' }),
    page.getByRole('button', { name: 'Show looks' }),
    page.getByRole('switch', { name: 'Duotone' }),
    page.getByRole('switch', { name: 'Duotone' }),
    page.getByRole('button', { name: 'Main menu' }),
  ]
  for (const control of controls) {
    await still(page)
    const properties = await moved(control)
    expect(properties, `${control}`).not.toEqual([])
    expect(properties.filter((property) => !cheap.test(property)), `${control}`).toEqual([])
  }
})

test('holds the page up for no long task during a drag, a straightening, a toggle and opening the looks', async ({ page, browser }) => {
  await open(page)
  await page.getByRole('tab', { name: /^Effects/ }).click()
  await still(page)
  /** What Chrome ran, or waited for, in the long tasks of each action, to say why one failed. */
  const traces: string[] = []
  const whole: Record<string, number> = {}
  const longest = async (action: string, what: () => Promise<unknown>) => {
    const settled = async () => {
      await expect(artwork(page)).toHaveAttribute('aria-busy', 'false')
      await still(page)
    }
    const task = await measured(browser, page, what, { settled })
    if (task.told.length) traces.push(`${action}:`, ...task.told.slice(0, 6))
    whole[action] = task.whole
    return task.longest
  }
  const times = {
    drag: await longest('drag', () => drag(page)),
    toggle: await longest('toggle', () => page.getByRole('switch', { name: 'Duotone' }).click()),
    hide: await longest('hide', () => page.getByRole('button', { name: 'Hide looks' }).click()),
    show: await longest('show', () => page.getByRole('button', { name: 'Show looks' }).click()),
    curve: 0,
    straighten: 0,
  }
  // Switching it on counts the histogram, which is not the drag.
  await openCurves(page)
  times.curve = await longest('curve', () => bend(page))
  await page.getByRole('tab', { name: /^Crop/ }).click()
  // The section before stays in the page for a frame, and its slider would be dragged instead.
  await expect(page.locator('#settings [role="tabpanel"]')).toHaveCount(1)
  await still(page)
  times.straighten = await longest('straighten', () => drag(page))
  console.log('longest tasks, ms', JSON.stringify(times))
  if (onWindowsRunner) console.log('their whole length, ms', JSON.stringify(whole))
  if (traces.length) console.log(traces.join('\n'))
  for (const [what, time] of Object.entries(times)) expect(time, what).toBeLessThan(limit)
})

test('holds the page up for no long task while a handle is dragged on the picture', async ({ page, browser }) => {
  await open(page)
  await page.getByRole('tab', { name: /^Effects/ }).click()
  // The section before stays in the page for a frame, ahead of the list.
  await expect(page.locator('#settings [role="tabpanel"]')).toHaveCount(1)
  await still(page)
  const bloom = page.getByRole('switch', { name: 'Bloom' })
  if (!(await bloom.isChecked())) await bloom.click()
  // The ring's grip: its drag takes the light in from the edges, which shows in the picture.
  const grip = page.getByTestId('guides').getByRole('slider', { name: 'Bloom radius' })
  await expect(artwork(page)).toHaveAttribute('aria-busy', 'false')
  await still(page)
  const before = await artwork(page).evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL())
  await judge(browser, page, 'dragging a handle', async () => {
    const at = (await grip.boundingBox())!
    await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2)
    await page.mouse.down()
    for (let step = 1; step <= 40; step++) await page.mouse.move(at.x + at.width / 2 - step * 7, at.y + at.height / 2)
    await expect(artwork(page)).toHaveAttribute('aria-busy', 'false')
    await page.mouse.up()
  })
  await expect(grip).not.toHaveAttribute('aria-valuetext', 'Whole picture')
  expect(await artwork(page).evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL())).not.toBe(before)
})

/** The time until the page has drawn its answer to a key or a press, in ms. */
const answered = (control: Locator, event: { key: string; altKey: boolean } | 'press', where = '[aria-label="Settings"]') =>
  control.evaluate(async (element: HTMLElement, [event, where]) => {
    const from = performance.now()
    const changed = new Promise<void>((done) => {
      const observer = new MutationObserver(() => {
        observer.disconnect()
        done()
      })
      observer.observe(document.querySelector(where)!, { subtree: true, childList: true, attributes: true, characterData: true })
    })
    if (event === 'press') {
      const at = element.getBoundingClientRect()
      const held = { bubbles: true, button: 0, pointerId: 1, pointerType: 'mouse', clientX: at.x + at.width / 4, clientY: at.y + at.height / 2 }
      element.dispatchEvent(new PointerEvent('pointerdown', held))
      element.dispatchEvent(new PointerEvent('pointerup', held))
    } else element.dispatchEvent(new KeyboardEvent('keydown', { ...event, bubbles: true }))
    await changed
    await new Promise(requestAnimationFrame)
    return performance.now() - from
  }, [event, where] as const)

/** The middle one of three answers: a hosted machine now and then holds a single one up. */
async function usualAnswer(answer: (time: number) => Promise<number>): Promise<number> {
  const times = []
  for (let time = 0; time < 3; time++) times.push(await answer(time))
  return times.sort((a, b) => a - b)[1]!
}

test('answers an opacity drag and a reorder of four layers at once, and holds the page up for no long task', async ({ page, browser }) => {
  await open(page)
  await page.getByRole('tab', { name: 'Layers' }).click()
  for (const look of ['Braille cyan', 'Classic ASCII', 'Green terminal']) {
    await page.getByRole('button', { name: 'Add layer' }).click()
    await page.getByRole('menuitem', { name: 'Style' }).click()
    await page.getByRole('radio', { name: look, exact: true }).click()
    await expect(artwork(page)).toHaveAttribute('aria-busy', 'false')
  }
  const rows = page.getByRole('list', { name: 'Layers' }).locator('button[aria-keyshortcuts]')
  await expect(rows).toHaveCount(4)
  // The previews of the rows are drawn when there is nothing else to do.
  await expect(page.locator('[data-slot="skeleton"]')).toHaveCount(0, { timeout: 180_000 })
  await still(page)
  const settled = async () => {
    await expect(artwork(page)).toHaveAttribute('aria-busy', 'false')
    await still(page)
  }
  const drawn = () => artwork(page).evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL())

  const before = await drawn()
  const opacity = await measured(browser, page, () => drag(page), { settled })
  // The drag did change the picture.
  expect(await drawn()).not.toBe(before)
  const slider = await answered(page.locator('[data-slot="slider-track"]').first(), 'press')
  await settled()

  await rows.first().focus()
  const order = await rows.allInnerTexts()
  const reorder = await measured(
    browser,
    page,
    async () => {
      await page.keyboard.press('Alt+ArrowDown')
      await page.keyboard.press('Alt+ArrowDown')
    },
    { settled },
  )
  expect(await rows.allInnerTexts()).not.toEqual(order)
  // Up, down and up again.
  const key = await usualAnswer(async (time) => {
    const answer = await answered(rows.nth(time % 2 ? 1 : 2), { key: time % 2 ? 'ArrowDown' : 'ArrowUp', altKey: true })
    await settled()
    return answer
  })

  const times = { opacity: opacity.longest, reorder: reorder.longest, 'answer to a press': Math.round(slider), 'answer to a key': Math.round(key) }
  console.log('longest tasks and first answers, ms, layers', JSON.stringify(times))
  for (const task of [opacity, reorder]) if (task.told.length) console.log(task.told.slice(0, 6).join('\n'))
  for (const [what, time] of Object.entries(times)) expect(time, what).toBeLessThan(limit)
})

test('holds the page up for no long task while a large background picture is chosen', async ({ page, browser }) => {
  await open(page)
  await page.getByRole('button', { name: /^Background/ }).click()
  await page.getByRole('combobox', { name: 'Mode', exact: true }).click()
  await page.getByRole('option', { name: 'Your picture' }).click()
  await expect(artwork(page)).toHaveAttribute('aria-busy', 'false')
  await still(page)
  // A photograph's worth of pixels, made in the page before anything is timed.
  await page.evaluate(async () => {
    const canvas = new OffscreenCanvas(4096, 4096)
    const context = canvas.getContext('2d')!
    for (let i = 0; i < 400; i++) {
      context.fillStyle = `hsl(${i * 37} 60% ${20 + (i % 60)}%)`
      context.fillRect((i * 613) % 4096, (i * 977) % 4096, 700, 500)
    }
    const file = new File([await canvas.convertToBlob({ type: 'image/jpeg' })], 'large.jpg', { type: 'image/jpeg' })
    Object.assign(window, { file })
  })
  await page.waitForTimeout(500)
  const before = await artwork(page).evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL())
  await judge(browser, page, 'choosing a picture', async () => {
    await page.evaluate(() => {
      const input = document.querySelector<HTMLInputElement>('input[aria-label="Background picture"]')!
      const held = new DataTransfer()
      held.items.add((window as unknown as { file: File }).file)
      input.files = held.files
      input.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await expect.poll(() => artwork(page).evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL())).not.toBe(before)
    await expect(artwork(page)).toHaveAttribute('aria-busy', 'false')
  })
})

/** Opens the sample, enlarged to a photograph's size, and leaves it to be cut out. */
async function openLarge(page: Page) {
  await page.evaluate(async () => {
    const bitmap = await createImageBitmap(await (await fetch('samples/grey-studio.jpg')).blob())
    const scale = 4096 / Math.max(bitmap.width, bitmap.height)
    const canvas = new OffscreenCanvas(Math.round(bitmap.width * scale), Math.round(bitmap.height * scale))
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    const held = new DataTransfer()
    held.items.add(new File([await canvas.convertToBlob({ type: 'image/jpeg' })], 'large.jpg', { type: 'image/jpeg' }))
    const input = document.querySelector<HTMLInputElement>('input[aria-label="Photo file"]')!
    input.files = held.files
    input.dispatchEvent(new Event('change', { bubbles: true }))
  })
}

const cutoutReady = (page: Page) => page.getByRole('status').filter({ hasText: 'Cutout ready' })

test('holds the page up for no long task while the cutout of a large photo arrives', async ({ page, browser }) => {
  await open(page)
  await openLarge(page)
  await expect(page.getByRole('status').filter({ hasText: 'Photo opened' })).toBeVisible()
  await expect(artwork(page)).toHaveAttribute('aria-busy', 'false')
  await judge(browser, page, 'cutting out', async () => {
    await expect(cutoutReady(page)).toBeVisible({ timeout: 90_000 })
    await page.waitForTimeout(1500)
  })
  // Every stroke is painted over a mask as large as the photo.
  await page.getByRole('tab', { name: /^Cutout/ }).click()
  await page.getByRole('button', { name: 'Refine edges', exact: true }).click()
  await page.getByRole('button', { name: 'Erase', exact: true }).click()
  await page.getByRole('slider', { name: 'Brush size' }).press('End')
  await still(page)
  const box = (await page.getByTestId('brush').boundingBox())!
  const before = await artwork(page).evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL())
  await judge(browser, page, 'brushing', async () => {
    await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.6)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.65, { steps: 30 })
    await page.mouse.up()
    await expect.poll(() => artwork(page).evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL())).not.toBe(before)
    await expect(artwork(page)).toHaveAttribute('aria-busy', 'false')
  })
})

test('holds the page up for no long task while the crop is fitted to a large turned photo', async ({ page, browser }) => {
  await open(page)
  await openLarge(page)
  // Until then the page still shows the sample, whose cutout would offer the fits.
  await expect(cutoutReady(page)).toBeVisible({ timeout: 90_000 })
  await page.getByRole('tab', { name: /^Crop/ }).click()
  const fits = [page.getByRole('button', { name: 'Fit to face' }), page.getByRole('button', { name: 'Fit to subject' })]
  // The faces of a photo this large take a while.
  for (const fit of fits) await expect(fit).toBeEnabled({ timeout: 90_000 })
  await page.getByRole('button', { name: 'Rotate right' }).click()
  const angle = page.getByRole('textbox', { name: 'Straighten value' })
  await angle.fill('8')
  await angle.press('Enter')
  await expect(artwork(page)).toHaveAttribute('aria-busy', 'false')
  await page.waitForTimeout(1500)
  const longest: Record<string, number> = {}
  const whole: Record<string, number> = {}
  for (const [name, fit] of [['face', fits[0]!], ['subject', fits[1]!]] as const) {
    const zoom = page.getByRole('textbox', { name: 'Zoom value' })
    const before = await zoom.inputValue()
    const task = await measured(browser, page, async () => {
      await fit.click()
      await expect(zoom).not.toHaveValue(before)
      await page.waitForTimeout(1500)
    })
    if (task.told.length) console.log(name, task.told.slice(0, 8).join('\n'))
    // The observer can tell of a task from before the trace, which only its time then shows.
    if (task.whole >= limit) console.log(name, 'long tasks, each with its ms after the trace began', JSON.stringify(task.counted))
    longest[name] = task.longest
    whole[name] = task.whole
  }
  console.log('longest tasks, ms, fitting', JSON.stringify(longest))
  if (onWindowsRunner) console.log('their whole length, ms, fitting', JSON.stringify(whole))
  expect(Math.max(...Object.values(longest))).toBeLessThan(limit)
})

// What the tests above judge by on the Windows runner, on every system.
test('counts against the limit a task that keeps the thread busy, by the time it ran too', async ({ page, browser }) => {
  await page.goto(address)
  const task = await measured(
    browser,
    page,
    async () => {
      await page.evaluate(
        () =>
          new Promise<void>((done) =>
            setTimeout(() => {
              const end = performance.now() + 3 * 100
              while (performance.now() < end);
              done()
            }),
          ),
      )
    },
    { byRun: true, settled: () => page.waitForTimeout(500) },
  )
  expect(task.longest).toBeGreaterThan(limit)
  // And that was what it ran, not the whole of a task the trace did not hold.
  expect(task.told.length).toBeGreaterThan(0)
})

test('answers typing and a drag of a text at once, and holds the page up for no long task', async ({ page, browser }) => {
  await open(page)
  await page.getByRole('button', { name: 'Close', exact: true }).click()
  await page.keyboard.press('t')
  const words = page.getByRole('textbox', { name: 'Words' })
  await expect(words).toBeFocused()
  await expect(artwork(page)).toHaveAttribute('aria-busy', 'false')
  await judge(browser, page, 'typing a text', async () => {
    await words.pressSequentially('Portrait of the year', { delay: 20 })
    await expect(artwork(page)).toHaveAttribute('aria-busy', 'false')
  })
  for (const drawn of ['Plain', 'In picture style']) {
    await page.getByRole('button', { name: drawn, exact: true }).click()
    await expect(artwork(page)).toHaveAttribute('aria-busy', 'false')
    const moved = await usualAnswer(async () => {
      const answer = await answered(page.locator('[data-text]'), { key: 'ArrowRight', altKey: false }, 'main')
      await page.locator('[data-text]').evaluate((frame) => frame.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowRight', bubbles: true })))
      await expect(artwork(page)).toHaveAttribute('aria-busy', 'false')
      return answer
    })
    console.log(`first answer, ms, an arrow on a text, ${drawn}`, Math.round(moved))
    expect(moved).toBeLessThan(limit)
    const frame = (await page.locator('[data-text]').boundingBox())!
    const [x, y] = [frame.x + frame.width / 2, frame.y + frame.height / 2]
    await judge(browser, page, `dragging a text, ${drawn}`, async () => {
      await page.mouse.move(x, y)
      await page.mouse.down()
      for (let step = 1; step <= 40; step++) await page.mouse.move(x + step, y - step * 2)
      await page.mouse.up()
      await expect(artwork(page)).toHaveAttribute('aria-busy', 'false')
    })
  }
})

const node = (page: Page, id: string) => page.locator(`.react-flow__node[data-id="${id}"]`)

/** The graph with four branches, once all of their previews are drawn. */
async function openBranches(page: Page) {
  await open(page)
  await page.getByRole('button', { name: 'Flow', exact: true }).click()
  await expect(page.getByRole('img', { name: 'Preview, Branch 1' })).toBeVisible()
  for (const branch of [2, 3, 4]) {
    // The menu of the branch before has to be gone, or its items are the ones found.
    await expect(page.getByRole('menu')).toHaveCount(0)
    await page.getByRole('button', { name: 'Add node', exact: true }).click()
    await page.getByRole('menuitem', { name: 'New branch', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Print', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Halftone dots', exact: true }).click()
    await expect(page.getByRole('img', { name: `Preview, Branch ${branch}` })).toBeVisible()
  }
  await page.getByRole('button', { name: 'Fit', exact: true }).click()
  await expect(page.locator('[data-testid="preview"][aria-busy="true"]')).toHaveCount(0)
  await still(page)
}

const forgetRenders = (page: Page) => page.evaluate(() => (window as unknown as { rendered: Set<Element> }).rendered.clear())
/** How many of the elements that match have been rendered since they were last forgotten. */
const renderedOf = (page: Page, selector: string) =>
  page.evaluate((selector) => {
    const rendered = (window as unknown as { rendered: Set<Element> }).rendered
    return [...document.querySelectorAll(selector)].filter((each) => rendered.has(each)).length
  }, selector)

/** Drags a setting of the first branch's style; `held` and `arrived` run while it is still held. */
async function dragSetting(page: Page, held = async () => {}, arrived = async () => {}) {
  const track = (await node(page, '1:style:0').locator('[data-slot="slider-track"]').first().boundingBox())!
  const y = track.y + track.height / 2
  await page.mouse.move(track.x + track.width * 0.2, y)
  await page.mouse.down()
  await page.mouse.move(track.x + track.width * 0.3, y)
  await held()
  for (let step = 1; step <= 40; step++) await page.mouse.move(track.x + track.width * (0.3 + step / 80), y)
  await expect(page.locator('[data-testid="preview"][aria-busy="true"]')).toHaveCount(0)
  await arrived()
  await page.mouse.up()
}

test('renders no node of another branch while a setting is dragged in one of four', async ({ page, browser }) => {
  await noteRenders(page)
  await openBranches(page)
  let found = { own: 0, others: -1 }
  await dragSetting(
    page,
    async () => {
      await expect(page.getByRole('button', { name: 'Undo' })).toBeEnabled()
      await expect(page.locator('[data-testid="preview"][aria-busy="true"]')).toHaveCount(0)
      await forgetRenders(page)
    },
    async () => {
      found = {
        own: await renderedOf(page, '[data-id="1:style:0"] *'),
        others: await renderedOf(page, '[data-id="photo"] .bg-card *, [data-id^="2:"] .bg-card *, [data-id^="3:"] .bg-card *, [data-id^="4:"] .bg-card *'),
      }
    },
  )
  expect(found.own).toBeGreaterThan(0)
  expect(found.others).toBe(0)
  await judge(browser, page, 'a setting in one of four branches', () => dragSetting(page))
})

test('renders neither the editor nor a node while a node is dragged', async ({ page }) => {
  await noteRenders(page)
  await openBranches(page)
  const header = (await node(page, '1:output').getByRole('heading').boundingBox())!
  await page.mouse.move(header.x + 4, header.y + 4)
  await page.mouse.down()
  await page.mouse.move(header.x + 14, header.y + 14)
  await still(page)
  await forgetRenders(page)
  const before = await node(page, '1:output').boundingBox()
  for (let step = 1; step <= 30; step++) await page.mouse.move(header.x + 14 + step * 2, header.y + 14 + step)
  expect(await node(page, '1:output').boundingBox()).not.toEqual(before)
  expect(await renderedOf(page, '.h-dvh, .react-flow__node .bg-card, .react-flow__node .bg-card *')).toBe(0)
  await page.mouse.up()
})

const playFor = (page: Page) => page.waitForTimeout(3000)

/** The editor playing a ready-made motion, with the picture moving. */
async function play(page: Page) {
  await open(page)
  await page.getByRole('tab', { name: 'Animation' }).click()
  await page.getByRole('radio', { name: 'Shimmering ASCII', exact: true }).click()
  // The pointer would keep the small preview moving.
  await page.mouse.move(0, 0)
  await expect.poll(() => artwork(page).getAttribute('data-phase')).not.toBe('')
  await playFor(page)
}

test('renders nothing again while a motion plays', async ({ page }) => {
  await noteRenders(page)
  await play(page)
  await still(page)
  await page.evaluate(() => (window as unknown as { rendered: Set<Element> }).rendered.clear())
  const before = await artwork(page).getAttribute('data-phase')
  // Half a loop, so that the picture on screen is another one.
  await page.waitForTimeout(1500)
  expect(await artwork(page).getAttribute('data-phase')).not.toBe(before)
  expect(await page.evaluate(() => [...(window as unknown as { rendered: Set<Element> }).rendered].map((each) => each.outerHTML.slice(0, 120)))).toEqual([])
})

test('has no long task while a motion plays', async ({ browser, page }) => {
  await play(page)
  await judge(browser, page, 'playing', () => playFor(page))
})

test('holds the page up for no long task while a side of four branches in three merges is changed', async ({ page, browser }) => {
  await open(page)
  await page.getByRole('button', { name: 'Flow', exact: true }).click()
  const node = (name: string) => page.locator(`.react-flow__node[aria-label="${name}"]`)
  const drawn = () => expect(page.locator('[data-testid="preview"][aria-busy="true"]')).toHaveCount(0, { timeout: 120_000 })
  const add = async (...items: string[]) => {
    await expect(page.getByRole('menu')).toHaveCount(0)
    await still(page)
    await page.getByRole('button', { name: 'Add node', exact: true }).click()
    for (const [i, name] of items.entries()) {
      const item = page.getByRole('menuitem', { name, exact: true })
      if (i < items.length - 1) await item.hover()
      else await item.click()
    }
    await drawn()
  }
  await expect(node('Output, branch 1')).toBeVisible()
  for (const [i, style] of [['Print', 'Halftone dots'], ['Characters', 'Braille dots'], ['Characters', 'ASCII']].entries()) {
    await add('New branch', ...style)
    await expect(node(`Output, branch ${i + 2}`)).toBeVisible()
    await drawn()
  }
  // Each merge takes the one before and another branch, which stays the selected one.
  for (const [i, from] of ['Branch 1', 'Merge 1', 'Merge 2'].entries()) {
    await expect(page.getByRole('menu')).toHaveCount(0)
    await page.getByRole('button', { name: 'Fit', exact: true }).click()
    await node(`Output, ${from.toLowerCase()}`).getByRole('button', { name: /^Output menu/ }).click()
    await page.getByRole('menuitem', { name: 'Merge with' }).hover()
    await page.getByRole('menuitem', { name: `Branch ${i + 2}`, exact: true }).click()
    await expect(node(`Merge ${i + 1}`)).toBeVisible()
    await drawn()
  }
  await page.getByRole('button', { name: 'Studio', exact: true }).click()
  await expect(page.getByRole('group', { name: 'Merged picture. Settings of' }).getByRole('button')).toHaveCount(4)
  // The side on top, whose settings the picture shows most of.
  await page.getByRole('group', { name: 'Merged picture. Settings of' }).getByRole('button', { name: 'Branch 4' }).click()
  await expect(artwork(page)).toHaveAttribute('aria-busy', 'false')
  await still(page)
  const before = await artwork(page).evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL())
  await judge(browser, page, 'a slider of one side of three merges', () => drag(page))
  expect(await artwork(page).evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL())).not.toBe(before)

  // The page stays free however much the worker draws, so what it draws is counted: a change of
  // one side draws that side and the merges, and not the other three sides.
  for (const worker of page.workers()) {
    await worker.evaluate(() => {
      const counted = self as unknown as { draws: number }
      counted.draws = 0
      if (typeof WebGL2RenderingContext === 'undefined') return
      for (const name of ['drawArrays', 'drawArraysInstanced'] as const) {
        const draw = WebGL2RenderingContext.prototype[name] as (...args: number[]) => void
        WebGL2RenderingContext.prototype[name] = function (this: WebGL2RenderingContext, ...args: number[]) {
          counted.draws++
          draw.apply(this, args)
        } as never
      }
    })
  }
  const counts = () => Promise.all(page.workers().map((worker) => worker.evaluate(() => (self as unknown as { draws?: number }).draws ?? 0)))
  const drawsOf = async (change: () => Promise<unknown>) => {
    await still(page)
    await Promise.all(page.workers().map((worker) => worker.evaluate(() => void ((self as unknown as { draws: number }).draws = 0))))
    const shown = await artwork(page).evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL())
    await change()
    await expect.poll(() => artwork(page).evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL())).not.toBe(shown)
    await expect(artwork(page)).toHaveAttribute('aria-busy', 'false')
    await still(page)
    return (await counts()).reduce((sum, count) => sum + count, 0)
  }
  const side = await drawsOf(() => page.locator('[data-slot="slider-thumb"] input').first().press('ArrowLeft'))
  // The light of the photo is every side's, so all four are drawn again.
  await page.getByRole('tab', { name: /^Photo/ }).click()
  const exposure = page.getByRole('textbox', { name: 'Exposure value' })
  const all = await drawsOf(async () => {
    await exposure.fill('1')
    await exposure.press('Enter')
  })
  console.log('draws, one side and every side', side, all)
  expect(side).toBeLessThan(all * 0.7)
})
