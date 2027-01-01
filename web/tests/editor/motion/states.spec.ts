/** A motion meeting the rest of the editor: Flow, layers, the keyboard and the other file formats. */
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { expect as baseExpect, test, type Page } from '@playwright/test'
import type {} from './harness'

// Software WebGL draws slowly, and the gallery draws beside the preview.
const expect = baseExpect.configure({ timeout: 60_000 })

test.beforeEach(({ page }) => page.addInitScript(() => localStorage.setItem('portraitator-cutout', 'off')))

const artwork = (page: Page) => page.getByTestId('artwork')
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const dialog = (page: Page) => page.getByRole('dialog')
const track = (page: Page) => page.getByRole('slider', { name: 'Time' })
const radio = (page: Page, name: string) => page.getByRole('radio', { name, exact: true })
const moving = (page: Page, name: string) => page.getByRole('list', { name: 'Moving effects' }).getByRole('switch', { name, exact: true })
const section = (page: Page, name: string) => page.getByRole('tab', { name: new RegExp(`^${name}`) }).click()

const file = fileURLToPath(new URL('../../../public/samples/studio-suit.jpg', import.meta.url))
const node = (page: Page, name: string) => page.locator(`.react-flow__node[aria-label="${name}"]`)
/** The picture on the card of the node that Studio shows. */
const preview = (page: Page) => page.locator('.react-flow__node').filter({ hasText: 'Shown' }).getByRole('img')
const shown = (page: Page) => preview(page).evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL())

/** The picture is there, and is drawn anew as time passes. */
async function moves(page: Page) {
  await expect(preview(page)).toBeVisible()
  const first = await shown(page)
  await expect.poll(() => shown(page)).not.toBe(first)
}

async function stands(page: Page) {
  await page.waitForTimeout(1000)
  const stood = await shown(page)
  await page.waitForTimeout(500)
  expect(await shown(page)).toBe(stood)
}

async function settled(page: Page) {
  await expect(artwork(page)).toBeVisible()
  await expect(artwork(page)).toHaveAttribute('aria-busy', 'false')
}

async function open(page: Page) {
  await page.goto('/')
  await settled(page)
  await button(page, 'Close').click()
  await section(page, 'Animation')
}

async function play(page: Page, name = 'Shimmering ASCII') {
  await radio(page, name).click()
  await expect(button(page, 'Pause')).toBeVisible()
}

async function seek(page: Page, index: number, seconds: number) {
  await track(page).fill(String(index))
  await expect(artwork(page)).toHaveAttribute('data-phase', String(index / (seconds * 24)))
  await settled(page)
}

/** The file the export dialog makes in a format. */
async function exported(page: Page, format: string) {
  await button(page, 'Export').click()
  await dialog(page).getByRole('button', { name: format, exact: true }).click()
  const [made] = await Promise.all([page.waitForEvent('download', { timeout: 120_000 }), dialog(page).getByRole('button', { name: 'Download' }).click()])
  const text = await readFile(await made.path(), 'utf8')
  await page.keyboard.press('Escape')
  await expect(dialog(page)).toBeHidden()
  return text
}

/** Characters that leave a mark. */
const marks = (text: string) => [...text].filter((each) => each.trim() && each !== '⠀').length

test('plays a motion in Flow opened while it plays, also on a node added then', async ({ page }) => {
  await open(page)
  await play(page)
  await button(page, 'Flow').click()
  await moves(page)
  await expect(button(page, 'Pause')).toBeVisible()
  await button(page, 'Style ASCII menu').click()
  await page.getByRole('menuitem', { name: 'Duplicate' }).click()
  await node(page, 'Style ASCII 2').getByRole('button', { name: 'Use the photo' }).click()
  await button(page, 'Fit').click()
  const copy = node(page, 'Style ASCII 2').getByRole('img')
  await expect(copy).toBeVisible()
  const first = await copy.evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL())
  await expect.poll(() => copy.evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL())).not.toBe(first)
  // Frames follow one another without a spinner over them.
  await expect(page.locator('[data-testid="preview"][aria-busy="true"]')).toHaveCount(0)
  const busy = await page.evaluate(async () => {
    let busy = 0
    for (let i = 0; i < 20; i++) {
      await new Promise((resolve) => setTimeout(resolve, 50))
      busy += document.querySelectorAll('[data-testid="preview"][aria-busy="true"]').length
    }
    return busy
  })
  expect(busy).toBe(0)
})

test('keeps Flow playing through another photo, and stands on its picture when paused', async ({ page }) => {
  await open(page)
  await play(page)
  await button(page, 'Flow').click()
  await moves(page)
  const before = await preview(page).evaluate((canvas: HTMLCanvasElement) => canvas.height / canvas.width)
  await page.getByLabel('Photo file').setInputFiles(file)
  await expect.poll(() => preview(page).evaluate((canvas: HTMLCanvasElement) => canvas.height / canvas.width)).not.toBe(before)
  await moves(page)
  await button(page, 'Pause').click()
  await stands(page)
})

test('draws no frame of Flow while the tab is hidden', async ({ page }) => {
  await open(page)
  await play(page)
  await button(page, 'Flow').click()
  await moves(page)
  const hidden = (value: boolean) => page.evaluate((value) => void Object.defineProperty(document, 'hidden', { configurable: true, get: () => value }), value)
  await hidden(true)
  await stands(page)
  await hidden(false)
  await moves(page)
})

test('plays in Flow under reduced motion only when asked to', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await open(page)
  await radio(page, 'Shimmering ASCII').click()
  await button(page, 'Flow').click()
  await expect(button(page, 'Play')).toBeVisible()
  await stands(page)
  await button(page, 'Play').click()
  await moves(page)
})

test('stops at a frame of Flow that cannot be drawn, says why, and plays again once it can', async ({ page }) => {
  await open(page)
  await play(page)
  await button(page, 'Flow').click()
  await moves(page)
  await node(page, 'Style ASCII').getByRole('heading').click()
  const characters = page.getByRole('textbox', { name: 'Custom characters, light to dense' })
  await characters.fill('漢')
  await characters.press('Enter')
  await expect(node(page, 'Style ASCII').getByRole('alert')).toContainText('This could not be drawn.')
  await expect(button(page, 'Play')).toBeVisible()
  await characters.fill('')
  await characters.press('Enter')
  await expect(page.getByText(/This could not be drawn/)).toHaveCount(0)
  await button(page, 'Play').click()
  await moves(page)
})

test('toggles Flow with Space on the canvas, and leaves the key to a focused node', async ({ page }) => {
  await open(page)
  await play(page)
  await button(page, 'Flow').click()
  await moves(page)
  await page.getByRole('region', { name: 'Canvas' }).focus()
  await page.keyboard.press('Space')
  await expect(button(page, 'Play')).toBeVisible()
  await node(page, 'Photo').focus()
  await page.keyboard.press('Space')
  await page.waitForTimeout(500)
  await expect(button(page, 'Play')).toBeVisible()
})

test('keeps the motion of a saved look picked for a layered picture', async ({ page }) => {
  await open(page)
  await play(page, 'Rolling terminal')
  await button(page, 'Save look').click()
  await page.getByRole('textbox', { name: 'Name' }).fill('Mine')
  await button(page, 'Save').click()
  await radio(page, 'None').click()
  await expect(track(page)).toHaveCount(0)
  await section(page, 'Layers')
  await button(page, 'Add layer').click()
  await page.getByRole('menuitem', { name: 'Style' }).click()
  await expect(page.getByRole('menu')).toHaveCount(0)
  await page.getByRole('button', { name: /^Which looks/ }).click()
  await page.getByRole('menuitemradio', { name: 'Saved' }).click()
  await radio(page, 'Mine').click()
  await expect(track(page)).toBeVisible()
  await section(page, 'Animation')
  await expect(moving(page, 'CRT screen')).toBeChecked()
})

test('moves the layer a saved code rain is picked for, and no other', async ({ page }) => {
  await open(page)
  await play(page, 'Code rain')
  await button(page, 'Save look').click()
  await page.getByRole('textbox', { name: 'Name' }).fill('Mine')
  await button(page, 'Save').click()
  await radio(page, 'None').click()
  await section(page, 'Layers')
  await button(page, 'Add layer').click()
  await page.getByRole('menuitem', { name: 'Style' }).click()
  await expect(page.getByRole('menu')).toHaveCount(0)
  await page.getByRole('button', { name: /^Which looks/ }).click()
  await page.getByRole('menuitemradio', { name: 'Saved' }).click()
  await radio(page, 'Mine').click()
  await section(page, 'Animation')
  const rains = page.getByRole('list', { name: 'Moving effects' }).getByRole('switch', { name: /^Falling code/ })
  await expect(rains.and(page.getByRole('switch', { name: /layer 2/ }))).toBeChecked()
  await expect(page.getByRole('switch', { name: /^Falling code.*layer 1/ })).not.toBeChecked()
})

test('stops the time on the way from Flow to a still picture', async ({ page }) => {
  await open(page)
  await page.getByRole('button', { name: 'Flow', exact: true }).click()
  // A node that moves, wired to nothing that is shown.
  const panel = page.getByRole('navigation', { name: 'Nodes to add' })
  await panel.getByRole('combobox').fill('effects grain')
  await page.keyboard.press('Enter')
  const node = page.locator('.react-flow__node').filter({ hasText: 'Grain' })
  await node.getByRole('button', { name: 'Use the photo' }).click()
  await node.getByRole('heading').click()
  await page.getByRole('complementary', { name: 'Node settings' }).getByRole('slider', { name: 'Speed' }).press('End')
  await page.getByRole('button', { name: 'Play' }).click()
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible()
  await page.getByRole('button', { name: 'Studio', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Pause' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Flow', exact: true }).click()
  await node.getByRole('heading').click()
  await expect(page.getByRole('button', { name: 'Play' })).toBeVisible()
})

test('offers to draw a node of Flow again after its preview failed', async ({ page }) => {
  // The next picture asked of the drawing worker is answered with a failure instead.
  await page.addInitScript(() => {
    const post = Worker.prototype.postMessage
    Worker.prototype.postMessage = function (this: Worker, ...given: unknown[]) {
      const message = given[0] as { type?: string; channel?: string; id?: number }
      const flags = window as unknown as { failNext?: boolean }
      if (flags.failNext && message.type === 'draw' && message.channel === 'preview') {
        flags.failNext = false
        setTimeout(() => this.onmessage!(new MessageEvent('message', { data: { type: 'failed', id: message.id, message: 'Forced failure' } })))
        return
      }
      Reflect.apply(post, this, given)
    } as typeof post
  })
  await open(page)
  await settled(page)
  await page.evaluate(() => void Object.assign(window, { failNext: true }))
  await button(page, 'Flow').click()
  const failed = page.locator('.react-flow__node').filter({ has: page.getByRole('alert') })
  await expect(failed).toHaveCount(1)
  await expect(failed.getByRole('alert')).toContainText('This could not be drawn. Forced failure')
  const output = node(page, (await failed.getAttribute('aria-label'))!)
  const preview = output.getByRole('img')
  await expect(preview).toHaveCount(0)
  const box = () => output.getByTestId('preview').evaluate((each: HTMLElement) => [each.offsetWidth, each.offsetHeight])
  const before = await box()
  const again = output.getByRole('button', { name: 'Try again' })
  await again.focus()
  await page.keyboard.press('Enter')
  await expect(preview).toBeVisible()
  await expect(output.getByRole('alert')).toHaveCount(0)
  await expect(again).toHaveCount(0)
  expect(await box()).toEqual(before)
})

test('leaves Space alone while cropping, and for a held key', async ({ page }) => {
  await open(page)
  await play(page)
  await page.getByRole('banner').locator('svg').first().click()
  // A key held down is pressed again and again, and toggles once.
  await page.keyboard.down('Space')
  await page.keyboard.down('Space')
  await page.keyboard.up('Space')
  await expect(button(page, 'Play')).toBeVisible()

  await button(page, 'Crop').click()
  await page.getByRole('banner').locator('svg').first().click()
  await page.keyboard.press('Space')
  await button(page, 'Done').click()
  await expect(button(page, 'Play')).toBeVisible()
})

test('writes text of the paused frame', async ({ page }) => {
  await open(page)
  await play(page, 'Appearing Braille')
  await button(page, 'Pause').click()
  await seek(page, 48, 4)
  const whole = await exported(page, 'Text')
  await seek(page, 5, 4)
  const early = await exported(page, 'Text')
  expect(marks(early)).toBeLessThan(marks(whole) / 2)

  // Code rain moves by light alone, which a vector file has and a text has not.
  await radio(page, 'Code rain').click()
  await button(page, 'Pause').click()
  await seek(page, 10, 3)
  const first = await exported(page, 'SVG')
  await seek(page, 30, 3)
  expect(await exported(page, 'SVG')).not.toBe(first)
})

for (const [id, phase] of [
  ['m-shimmer', 0.25],
  ['m-braille', 0.1],
  ['m-rain', 0.4],
] as const) {
  test(`writes the SVG of ${id} as it stands, and not the still one`, async ({ page }) => {
    await page.goto('/tests/editor/motion/harness.html')
    await page.waitForFunction(() => window.animation !== undefined)
    const found = await page.evaluate(([id, phase]) => window.animation.vectors('curls', id, phase), [id, phase] as const)
    console.log(`${id} SVG: ${found.paused.toFixed(2)} from the paused picture, the still one ${found.still.toFixed(2)}`)
    expect(found.paused).toBeLessThan(found.still)
  })
}

test('says which formats stay still, and names the size a video will have', async ({ page }) => {
  await open(page)
  await play(page, 'Rolling terminal')
  await button(page, 'Export').click()
  await dialog(page).getByRole('button', { name: '1920 px' }).click()
  // The photo is 1920 by 1281 at that edge, and a video loses the odd row.
  await expect(dialog(page)).toContainText('1920 × 1280 pixels')
  await dialog(page).getByRole('button', { name: 'Style grid', exact: true }).click()
  await expect(dialog(page)).toContainText('The style grid shows still pictures.')
  await dialog(page).getByRole('button', { name: 'Text', exact: true }).click()
  await expect(dialog(page)).toContainText('Text holds characters alone, so motion of light and of effects stays still in it.')
  await dialog(page).getByRole('button', { name: 'PNG', exact: true }).click()
  await expect(dialog(page)).not.toContainText('still pictures')
})
