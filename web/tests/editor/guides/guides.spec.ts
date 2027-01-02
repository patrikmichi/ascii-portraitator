import AxeBuilder from '@axe-core/playwright'
import { devices, expect as baseExpect, test, type Locator, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'

// Software WebGL draws slowly, and the gallery draws beside the preview.
const expect = baseExpect.configure({ timeout: 60_000 })

test.beforeEach(({ page }) => page.addInitScript(() => localStorage.setItem('portraitator-cutout', 'off')))

const artwork = (page: Page) => page.getByTestId('artwork')
const pixels = (page: Page) => artwork(page).evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL())
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const section = (page: Page, name: string) => page.getByRole('tab', { name: new RegExp(`^${name}`) }).click()
const guides = (page: Page) => page.getByTestId('guides')
const handle = (page: Page, name: string) => guides(page).getByRole('slider', { name, exact: true })
const effect = (page: Page, name: string) => page.getByRole('switch', { name, exact: true })
const undo = (page: Page) => button(page, 'Undo').first().click()

async function settled(page: Page) {
  await expect(artwork(page)).toHaveAttribute('aria-busy', 'false')
  return pixels(page)
}

async function redrawn(page: Page, before: string) {
  await expect.poll(() => pixels(page)).not.toBe(before)
  return settled(page)
}

async function open(page: Page) {
  await page.goto('/')
  await expect(artwork(page)).toBeVisible()
  await expect(page.locator('[data-thumbnail="look:a-classic"]')).toBeAttached()
  await settled(page)
  await button(page, 'Close').click()
}

/** Opens the effects, once the section before has left: it stays for a frame, ahead of the list. */
async function effects(page: Page) {
  await section(page, 'Effects')
  await expect(page.locator('#settings [role="tabpanel"]')).toHaveCount(1)
  await expect.poll(() => page.evaluate(() => document.getAnimations().length)).toBe(0)
}

/** Opens the effects and switches one on, once it is drawn. The sample's look has Bloom on already. */
async function add(page: Page, name: string) {
  const before = await settled(page)
  await effects(page)
  if (await effect(page, name).isChecked()) return settled(page)
  await effect(page, name).click()
  return redrawn(page, before)
}

/** Where the middle of a handle is, as shares of the picture. */
async function place(page: Page, name: string) {
  const at = (await handle(page, name).boundingBox())!
  const picture = (await artwork(page).boundingBox())!
  return { x: (at.x + at.width / 2 - picture.x) / picture.width, y: (at.y + at.height / 2 - picture.y) / picture.height }
}

/** Drags a handle to a place given as shares of the picture. */
async function dragTo(page: Page, name: string, x: number, y: number) {
  const at = (await handle(page, name).boundingBox())!
  const picture = (await artwork(page).boundingBox())!
  await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2)
  await page.mouse.down()
  await page.mouse.move(picture.x + picture.width * x, picture.y + picture.height * y, { steps: 8 })
  await page.mouse.up()
}

const value = (page: Page, name: string) => page.getByRole('textbox', { name: `${name} value` })

/** The average brightness of the squares at two opposite corners of a PNG. */
const corners = (page: Page, source: string) =>
  page.evaluate(async (source) => {
    const image = new Image()
    image.src = source
    await image.decode()
    const context = new OffscreenCanvas(image.width, image.height).getContext('2d')!
    context.drawImage(image, 0, 0)
    const side = Math.round(image.width / 8)
    const of = (x: number, y: number) => {
      const { data } = context.getImageData(x, y, side, side)
      return data.reduce((sum, each, i) => (i % 4 === 3 ? sum : sum + each), 0) / (side * side * 3)
    }
    return { first: of(0, 0), last: of(image.width - side, image.height - side), ratio: image.width / image.height }
  }, source)

async function exported(page: Page) {
  await button(page, 'Export').first().click()
  const download = page.waitForEvent('download')
  await button(page, 'Download').click()
  const png = await readFile((await (await download).path())!)
  await page.keyboard.press('Escape')
  return `data:image/png;base64,${png.toString('base64')}`
}

test('moves an effect by its dot and ring, each drag one step', async ({ page }) => {
  await open(page)
  const bloom = await add(page, 'Bloom')
  await expect(handle(page, 'Bloom position')).toHaveAttribute('aria-valuetext', '50% across, 50% down')
  await expect.poll(async () => (await place(page, 'Bloom position')).x).toBeCloseTo(0.5, 2)

  await dragTo(page, 'Bloom position', 0.2, 0.3)
  await expect(value(page, 'Bloom position across')).toHaveValue('20')
  await expect(value(page, 'Bloom position down')).toHaveValue('30')
  // Its ring comes from past the corners to the grip and goes on inward.
  await dragTo(page, 'Bloom radius', 0.45, 0.3)
  await expect.poll(async () => Number(await value(page, 'Radius').last().inputValue())).toBeLessThan(40)
  await redrawn(page, bloom)

  await undo(page)
  await expect(value(page, 'Radius').last()).toHaveValue('50')
  await expect(value(page, 'Bloom position across')).toHaveValue('20')
  await undo(page)
  await expect(value(page, 'Bloom position across')).toHaveValue('50')
  await expect(value(page, 'Radius').last()).toHaveValue('Whole picture')
  await expect.poll(() => pixels(page)).toBe(bloom)
})

const radius = (page: Page) => value(page, 'Radius').last()

test('gives Bloom a smaller radius with its first place, however it is set, in the same step', async ({ page }) => {
  await open(page)
  await add(page, 'Bloom')
  const slider = page.getByRole('slider', { name: 'Radius', exact: true }).last()
  const back = async () => {
    await undo(page)
    await expect(value(page, 'Bloom position across')).toHaveValue('50')
    await expect(radius(page)).toHaveValue('Whole picture')
    await expect(handle(page, 'Bloom radius')).toHaveAttribute('aria-valuetext', 'Whole picture')
    await expect(slider).toHaveAttribute('aria-valuetext', 'Whole picture')
    await expect(button(page, 'Undo').first()).toBeDisabled()
  }
  const set = [
    () => dragTo(page, 'Bloom position', 0.3, 0.3),
    () => handle(page, 'Bloom position').press('ArrowLeft'),
    () => page.getByTestId('pad').click({ position: { x: 10, y: 10 } }),
    () => page.getByTestId('pad').press('ArrowLeft'),
    async () => {
      await value(page, 'Bloom position across').fill('30')
      await value(page, 'Bloom position across').press('Enter')
    },
  ]
  for (const place of set) {
    await place()
    await expect(radius(page)).toHaveValue('50')
    await back()
  }
  // A radius that was chosen stays.
  await radius(page).fill('80')
  await radius(page).press('Enter')
  await dragTo(page, 'Bloom position', 0.3, 0.3)
  await expect(value(page, 'Bloom position across')).toHaveValue('30')
  await expect(radius(page)).toHaveValue('80')
})

test('takes a press that barely moves for no drag, and on the pad for a place', async ({ page }) => {
  await open(page)
  await add(page, 'Bloom')
  for (const name of ['Bloom position', 'Bloom radius']) {
    await grab(page, handle(page, name), 2, 1)
    await page.mouse.up()
  }
  await expect(across(page)).toHaveValue('50')
  await expect(radius(page)).toHaveValue('Whole picture')
  await expect(button(page, 'Undo').first()).toBeDisabled()
  await page.getByTestId('pad').click({ position: { x: 10, y: 10 } })
  await expect(across(page)).not.toHaveValue('50')
})

test('gives the picture as made on Reset of Bloom\'s position, and keeps a radius that was changed', async ({ page }) => {
  await open(page)
  const made = await add(page, 'Bloom')
  const reset = button(page, 'Reset Position')
  await dragTo(page, 'Bloom position', 0.3, 0.3)
  await redrawn(page, made)
  await reset.click()
  await expect(across(page)).toHaveValue('50')
  await expect(radius(page)).toHaveValue('Whole picture')
  await expect.poll(() => pixels(page)).toBe(made)
  // One step takes both back.
  await undo(page)
  await expect(across(page)).toHaveValue('30')
  await expect(radius(page)).toHaveValue('50')

  await radius(page).fill('80')
  await radius(page).press('Enter')
  await reset.click()
  await expect(across(page)).toHaveValue('50')
  await expect(radius(page)).toHaveValue('80')
})

/** Takes a handle or the pad with the mouse and moves it, the button staying down. */
async function grab(page: Page, target: Locator, dx: number, dy: number) {
  await target.scrollIntoViewIfNeeded()
  const box = (await target.boundingBox())!
  const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  await page.mouse.move(at.x, at.y)
  await page.mouse.down()
  await page.mouse.move(at.x + dx, at.y + dy, { steps: 6 })
  return { x: at.x + dx, y: at.y + dy }
}

const across = (page: Page) => value(page, 'Bloom position across')

test('keeps a drag whose handles leave in the middle of it, as a step of its own', async ({ page }) => {
  await open(page)
  await add(page, 'Bloom')
  await grab(page, handle(page, 'Bloom position'), 60, 0)
  await expect(across(page)).not.toHaveValue('50')
  const left = await across(page).inputValue()
  await page.keyboard.down('\\')
  await expect(guides(page)).toHaveCount(0)
  await page.mouse.up()
  await page.keyboard.up('\\')
  await radius(page).fill('80')
  await radius(page).press('Enter')
  await undo(page)
  await expect(radius(page)).toHaveValue('50')
  await expect(across(page)).toHaveValue(left)
})

for (const [name, target] of [
  ['a handle', (page: Page) => handle(page, 'Bloom position')],
  ['the pad', (page: Page) => page.getByTestId('pad')],
] as const) {
  test(`holds ${name} by its pointer when the focus leaves it, one drag one step`, async ({ page }) => {
    await open(page)
    await add(page, 'Bloom')
    const at = await grab(page, target(page), 30, 0)
    await expect(across(page)).not.toHaveValue('50')
    await target(page).evaluate((element: HTMLElement) => element.blur())
    await page.mouse.move(at.x + 20, at.y, { steps: 4 })
    await page.mouse.up()
    await expect(button(page, 'Undo').first()).toBeEnabled()
    await undo(page)
    await expect(across(page)).toHaveValue('50')
    await expect(button(page, 'Undo').first()).toBeDisabled()
  })

  test(`ends the drag of ${name} that loses its pointer`, async ({ page }) => {
    await open(page)
    await add(page, 'Bloom')
    const element = target(page)
    await element.evaluate((each) => each.addEventListener('pointerdown', (event) => (each.dataset.pointer = String((event as PointerEvent).pointerId))))
    const at = await grab(page, element, 30, 0)
    await expect(across(page)).not.toHaveValue('50')
    const left = await across(page).inputValue()
    await element.evaluate((each: HTMLElement) => each.releasePointerCapture(Number(each.dataset.pointer)))
    await page.mouse.move(at.x + 200, at.y + 100)
    await page.mouse.up()
    // Passing over it without a button moves nothing.
    const box = (await element.boundingBox())!
    await page.mouse.move(box.x + box.width / 2 + 5, box.y + box.height / 2)
    await page.mouse.move(box.x + box.width / 2 - 5, box.y + box.height / 2, { steps: 4 })
    await expect(across(page)).toHaveValue(left)
    await undo(page)
    await expect(across(page)).toHaveValue('50')
  })

  test(`puts ${name} back with Escape in the middle of a drag, with no step to undo`, async ({ page }) => {
    await open(page)
    const bloom = await add(page, 'Bloom')
    const at = await grab(page, target(page), 40, 20)
    await redrawn(page, bloom)
    await page.keyboard.press('Escape')
    await expect(across(page)).toHaveValue('50')
    await expect(radius(page)).toHaveValue('Whole picture')
    await page.mouse.move(at.x + 20, at.y, { steps: 4 })
    await page.mouse.up()
    await expect(across(page)).toHaveValue('50')
    await expect(button(page, 'Undo').first()).toBeDisabled()
    await expect.poll(() => pixels(page)).toBe(bloom)
  })
}

/** Whether a box lies within the stage, or fills it, and whether the stage has been scrolled. */
const inView = (target: Locator) =>
  target.evaluate((element) => {
    const stage = element.closest('[data-relayout]')!
    const [box, at] = [stage.getBoundingClientRect(), element.getBoundingClientRect()]
    return {
      scrolled: stage.scrollLeft + stage.scrollTop + stage.querySelector('[data-testid="picture"]')!.scrollLeft,
      // A box larger than the stage is in view once it takes all of it.
      inside:
        Math.min(at.right, box.right) - Math.max(at.left, box.left) >= Math.min(at.width, box.width) - 1 &&
        Math.min(at.bottom, box.bottom) - Math.max(at.top, box.top) >= Math.min(at.height, box.height) - 1,
    }
  })

for (const [name, target] of [
  ['a handle', (page: Page) => handle(page, 'Bloom position')],
  ['a text', (page: Page) => page.locator('[data-text]')],
] as const) {
  test(`pans to ${name} that Tab reaches outside the view, without scrolling`, async ({ page }) => {
    await open(page)
    await add(page, 'Bloom')
    if (name === 'a text') {
      await page.locator('body').press('t')
      await page.keyboard.press('Escape')
      await expect(target(page)).toBeVisible()
      await effects(page)
    }
    for (let i = 0; i < 5; i++) await button(page, 'Zoom in').click()
    const canvas = page.getByRole('group', { name: /^Canvas/ })
    await canvas.focus()
    for (let i = 0; i < 40; i++) await canvas.press('ArrowRight')
    expect((await inView(target(page))).inside).toBe(false)
    for (let i = 0; i < 8 && !(await target(page).evaluate((element) => element === document.activeElement)); i++) await page.keyboard.press('Tab')
    await expect(target(page)).toBeFocused()
    await expect.poll(() => inView(target(page))).toEqual({ scrolled: 0, inside: true })
  })
}

test('leaves the stage unscrolled as Tab goes over handles far outside the view', async ({ page }) => {
  await open(page)
  await add(page, 'Tilt blur')
  for (let i = 0; i < 8; i++) await button(page, 'Zoom in').click()
  const canvas = page.getByRole('group', { name: /^Canvas/ })
  await canvas.focus()
  for (let i = 0; i < 3; i++) {
    await page.keyboard.press('Tab')
    expect(await canvas.evaluate((stage) => [stage.scrollLeft, stage.scrollTop])).toEqual([0, 0])
  }
})

test('draws the pads from one small bitmap, not from copies of the photo', async ({ page }) => {
  await page.addInitScript(() => {
    const sizes: number[] = ((window as unknown as { copied: number[] }).copied = [])
    const put = OffscreenCanvasRenderingContext2D.prototype.putImageData as (...args: unknown[]) => void
    OffscreenCanvasRenderingContext2D.prototype.putImageData = function (this: OffscreenCanvasRenderingContext2D, ...args: unknown[]) {
      sizes.push(Math.max(this.canvas.width, this.canvas.height))
      put.apply(this, args)
    } as OffscreenCanvasRenderingContext2D['putImageData']
  })
  await open(page)
  await page.evaluate(() => ((window as unknown as { copied: number[] }).copied.length = 0))
  await add(page, 'Bloom')
  await add(page, 'Vignette')
  await expect(page.getByTestId('pad')).toHaveCount(2)
  await expect.poll(() => page.getByTestId('pad').last().locator('canvas').evaluate((canvas: HTMLCanvasElement) => canvas.width)).toBeGreaterThan(0)
  const copied = await page.evaluate(() => (window as unknown as { copied: number[] }).copied)
  expect(copied).toEqual([480])
})

test('names the handles, the pad and its numbers after the effect', async ({ page }) => {
  await open(page)
  await add(page, 'Vignette')
  await expect(handle(page, 'Vignette position')).toBeVisible()
  await expect(page.getByTestId('pad').last()).toHaveAccessibleName('Vignette position')
  await expect(value(page, 'Vignette position across')).toBeVisible()
  await expect(value(page, 'Vignette position down')).toBeVisible()
})

test('takes the handles away while the cutout is brushed', async ({ page }) => {
  await page.addInitScript(() => localStorage.removeItem('portraitator-cutout'))
  await open(page)
  await add(page, 'Vignette')
  await expect(guides(page)).toBeVisible()
  await section(page, 'Cutout')
  await button(page, 'Refine edges').click()
  await effects(page)
  await expect(page.getByTestId('brush')).toBeVisible()
  await expect(guides(page)).toHaveCount(0)
  await button(page, 'Done').click()
  await expect(guides(page)).toBeVisible()
})

test('draws an effect where its handle was left, in the preview and the export of a turned and cropped photo', async ({ page }) => {
  await open(page)
  await section(page, 'Crop')
  await button(page, 'Rotate right').click()
  await button(page, 'Crop').click()
  await page.getByTestId('bar').getByRole('button', { name: 'Square, 1:1', exact: true }).click()
  await button(page, 'Done').click()
  await add(page, 'Vignette')
  const before = await corners(page, await exported(page))
  expect(before.ratio).toBeCloseTo(1, 2)

  const plain = await settled(page)
  await dragTo(page, 'Vignette position', 0.03, 0.03)
  const moved = await redrawn(page, plain)
  const preview = await corners(page, moved)
  const file = await corners(page, await exported(page))
  // The corner under the handle is light now, and the one across from it dark.
  expect(file.first - file.last).toBeGreaterThan(before.first - before.last + 15)
  expect(Math.abs(preview.first - file.first)).toBeLessThan(8)
  expect(Math.abs(preview.last - file.last)).toBeLessThan(8)
})

test('leaves the handles off while cropping or comparing, and when they are hidden', async ({ page }) => {
  await open(page)
  await add(page, 'Bloom')
  await expect(guides(page)).toBeVisible()
  await button(page, 'Compare').click()
  await expect(guides(page)).toHaveCount(0)
  await button(page, 'Compare').click()
  await button(page, 'Crop').click()
  await expect(guides(page)).toHaveCount(0)
  await page.keyboard.press('Escape')
  await effects(page)
  await expect(guides(page)).toBeVisible()
  await section(page, 'Style')
  await expect(guides(page)).toHaveCount(0)
  await effects(page)

  await button(page, 'Hide guides of Bloom').click()
  await expect(guides(page)).toHaveCount(0)
  // Hidden, they stay so while settings are changed.
  await value(page, 'Bloom position across').fill('30')
  await value(page, 'Bloom position across').press('Enter')
  await expect(guides(page)).toHaveCount(0)
  await button(page, 'Show guides of Bloom').click()
  await expect(handle(page, 'Bloom position')).toHaveAttribute('aria-valuetext', '30% across, 50% down')
})

test('shows the handles of the effect that was worked on last', async ({ page }) => {
  await open(page)
  await add(page, 'Bloom')
  await add(page, 'Vignette')
  await expect(handle(page, 'Vignette position')).toBeVisible()
  await expect(handle(page, 'Bloom position')).toHaveCount(0)
  await button(page, 'Show guides of Bloom').click()
  await expect(handle(page, 'Bloom position')).toBeVisible()
  await expect(handle(page, 'Vignette position')).toHaveCount(0)
})

test('sets every place, band and angle by keyboard alone, a run of presses one step', async ({ page }) => {
  await open(page)
  await effects(page)
  for (const [name, down] of [['Bloom', '50'], ['Vignette', '50'], ['Zoom blur', '42'], ['Lens distortion', '50'], ['Kaleidoscope', '50'], ['Light leak', '50']]) {
    if (!(await effect(page, name!).isChecked())) {
      await effect(page, name!).focus()
      await page.keyboard.press('Space')
    }
    const dot = handle(page, `${name} position`)
    await dot.focus()
    await page.keyboard.down('ArrowRight')
    await page.keyboard.down('ArrowRight')
    await page.keyboard.up('ArrowRight')
    await page.keyboard.press('Shift+ArrowUp')
    await expect(dot).toHaveAttribute('aria-valuetext', `52% across, ${Number(down) - 10}% down`)
    await undo(page)
    await expect(dot).toHaveAttribute('aria-valuetext', `52% across, ${down}% down`)
    // The pad in the panel says the same, and takes the same keys.
    const pad = page.getByRole('listitem').filter({ has: effect(page, name!) }).getByTestId('pad')
    await expect(pad).toHaveAttribute('aria-valuetext', `52% across, ${down}% down`)
    await pad.focus()
    await page.keyboard.press('ArrowLeft')
    await expect(dot).toHaveAttribute('aria-valuetext', `51% across, ${down}% down`)
    await effect(page, name!).click()
    await expect(pad).toHaveCount(0)
  }

  await effect(page, 'Tilt blur').click()
  await handle(page, 'Tilt blur focus height').focus()
  await page.keyboard.press('ArrowDown')
  await expect(handle(page, 'Tilt blur focus height')).toHaveAttribute('aria-valuetext', '43% down')
  await handle(page, 'Tilt blur sharp band bottom edge').focus()
  // Up moves the line up: the band narrows from below and widens from above.
  const bottom = await place(page, 'Tilt blur sharp band bottom edge')
  await page.keyboard.press('ArrowUp')
  await expect(handle(page, 'Tilt blur sharp band bottom edge')).toHaveAttribute('aria-valuetext', '13%')
  expect((await place(page, 'Tilt blur sharp band bottom edge')).y).toBeLessThan(bottom.y)
  const top = await place(page, 'Tilt blur sharp band top edge')
  await handle(page, 'Tilt blur sharp band top edge').press('ArrowUp')
  await expect(handle(page, 'Tilt blur sharp band top edge')).toHaveAttribute('aria-valuetext', '14%')
  expect((await place(page, 'Tilt blur sharp band top edge')).y).toBeLessThan(top.y)
  await effect(page, 'Tilt blur').click()

  await effect(page, 'Kaleidoscope').click()
  await handle(page, 'Kaleidoscope turn').focus()
  await page.keyboard.press('ArrowLeft')
  await expect(handle(page, 'Kaleidoscope turn')).toHaveAttribute('aria-valuetext', '359 degrees')
})

test('drags the band and the angle by pointer', async ({ page }) => {
  await open(page)
  await add(page, 'Tilt blur')
  await dragTo(page, 'Tilt blur focus height', 0.5, 0.7)
  await expect(value(page, 'Focus height')).toHaveValue('70')
  await dragTo(page, 'Tilt blur sharp band bottom edge', 0.8, 0.95)
  await expect(value(page, 'Sharp band')).toHaveValue('25')
  await effect(page, 'Tilt blur').click()
  await add(page, 'Kaleidoscope')
  await dragTo(page, 'Kaleidoscope turn', 0.5, 0.9)
  await expect(handle(page, 'Kaleidoscope turn')).toHaveAttribute('aria-valuetext', '90 degrees')
})

test('places an effect on the pad, one drag one step', async ({ page }) => {
  await open(page)
  const bloom = await add(page, 'Bloom')
  const pad = page.getByTestId('pad')
  await pad.scrollIntoViewIfNeeded()
  const box = (await pad.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.25, box.y + box.height * 0.75, { steps: 8 })
  await page.mouse.up()
  await expect(value(page, 'Bloom position across')).toHaveValue('25')
  await expect(value(page, 'Bloom position down')).toHaveValue('75')
  await redrawn(page, bloom)
  await undo(page)
  await expect(value(page, 'Bloom position across')).toHaveValue('50')

  await value(page, 'Bloom position across').fill('120')
  await value(page, 'Bloom position across').press('Enter')
  await expect(value(page, 'Bloom position across')).toHaveAttribute('aria-invalid', 'true')
  await value(page, 'Bloom position across').press('Escape')
  await expect(value(page, 'Bloom position across')).toHaveValue('50')
})

test('gives Flow the pad in an effect, and no handles', async ({ page }) => {
  await open(page)
  await add(page, 'Bloom')
  await button(page, 'Flow').click()
  await page.getByRole('group', { name: 'Effect Bloom', exact: true }).getByRole('heading').click()
  const pad = page.getByTestId('pad')
  await expect(pad).toBeAttached()
  await pad.focus()
  await page.keyboard.press('ArrowRight')
  await expect(pad).toHaveAttribute('aria-valuetext', '51% across, 50% down')
  await expect(guides(page)).toHaveCount(0)
  await expect(button(page, 'Hide guides of Bloom')).toHaveCount(0)
})

for (const scheme of ['dark', 'light'] as const) {
  test(`has no serious accessibility problem with handles and a pad, ${scheme}`, async ({ page }) => {
    await page.addInitScript((theme) => localStorage.setItem('portraitator-theme', theme), scheme)
    await open(page)
    await add(page, 'Bloom')
    await expect(guides(page)).toBeVisible()
    await page.getByTestId('pad').scrollIntoViewIfNeeded()
    const { violations } = await new AxeBuilder({ page }).analyze()
    expect(violations.filter(({ impact }) => impact === 'serious' || impact === 'critical').map(({ id }) => id)).toEqual([])
  })
}

test.describe('by touch on a phone', () => {
  const { userAgent, deviceScaleFactor, isMobile, hasTouch } = devices['Pixel 7']
  test.use({ viewport: { width: 390, height: 844 }, userAgent, deviceScaleFactor, isMobile, hasTouch })

  test('grabs a handle with a finger, which does not move the page or the view', async ({ page }) => {
    await open(page)
    await add(page, 'Zoom blur')
    for (const name of ['Zoom blur position', 'Zoom blur clear area']) {
      const box = (await handle(page, name).boundingBox())!
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(43)
    }
    const number = (await value(page, 'Zoom blur position across').boundingBox())!
    expect(number.height).toBeGreaterThanOrEqual(44)
    const picture = (await artwork(page).boundingBox())!
    const finger = await page.context().newCDPSession(page)
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x?: number, y?: number) =>
      finger.send('Input.dispatchTouchEvent', { type, touchPoints: x === undefined ? [] : [{ x, y: y! }] })
    const at = (await handle(page, 'Zoom blur position').boundingBox())!
    // Grabbed well off its dot.
    const [x, y] = [at.x + at.width / 2 - 14, at.y + at.height / 2 + 10]
    await touch('touchStart', x, y)
    for (let step = 1; step <= 8; step++) await touch('touchMove', x + step * 5, y - step * 5)
    await touch('touchEnd')
    await expect.poll(async () => (await place(page, 'Zoom blur position')).x).toBeCloseTo(0.5 + 40 / picture.width, 2)
    await expect.poll(async () => (await place(page, 'Zoom blur position')).y).toBeCloseTo(0.42 - 40 / picture.height, 2)
    expect((await artwork(page).boundingBox())!).toEqual(picture)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
    await undo(page)
    await expect(handle(page, 'Zoom blur position')).toHaveAttribute('aria-valuetext', '50% across, 42% down')
  })

  test('keeps a handle with the first finger, a second one doing nothing', async ({ page }) => {
    await open(page)
    await add(page, 'Zoom blur')
    const middle = async (name: string) => {
      const box = (await handle(page, name).boundingBox())!
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
    }
    const [first, second] = [await middle('Zoom blur position'), await middle('Zoom blur clear area')]
    const clear = await handle(page, 'Zoom blur clear area').getAttribute('aria-valuetext')
    const placed = await handle(page, 'Zoom blur position').getAttribute('aria-valuetext')
    const finger = await page.context().newCDPSession(page)
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', ...touchPoints: { x: number; y: number; id: number }[]) =>
      finger.send('Input.dispatchTouchEvent', { type, touchPoints })
    await touch('touchStart', { ...first, id: 0 })
    await touch('touchStart', { ...first, id: 0 }, { ...second, id: 1 })
    for (let step = 1; step <= 6; step++) await touch('touchMove', { ...first, id: 0 }, { x: second.x + step * 8, y: second.y, id: 1 })
    await touch('touchEnd')
    await expect(handle(page, 'Zoom blur clear area')).toHaveAttribute('aria-valuetext', clear!)
    await expect(handle(page, 'Zoom blur position')).toHaveAttribute('aria-valuetext', placed!)
  })

  test('keeps the pad with the first finger, a second one doing nothing', async ({ page }) => {
    await open(page)
    await add(page, 'Zoom blur')
    const pad = page.getByTestId('pad').last()
    await pad.scrollIntoViewIfNeeded()
    const box = (await pad.boundingBox())!
    const at = (x: number, id: number) => ({ x: box.x + box.width * x, y: box.y + box.height / 2, id })
    const finger = await page.context().newCDPSession(page)
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', ...touchPoints: { x: number; y: number; id: number }[]) =>
      finger.send('Input.dispatchTouchEvent', { type, touchPoints })
    await touch('touchStart', at(0.25, 0))
    await expect(pad).toHaveAttribute('aria-valuetext', '25% across, 50% down')
    await touch('touchStart', at(0.25, 0), at(0.6, 1))
    for (let step = 1; step <= 6; step++) await touch('touchMove', at(0.25, 0), at(0.6 + step * 0.05, 1))
    await touch('touchEnd')
    await expect(pad).toHaveAttribute('aria-valuetext', '25% across, 50% down')
  })
})
