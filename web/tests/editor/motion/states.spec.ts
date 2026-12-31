/** A motion meeting the rest of the editor: Flow, layers, the keyboard and the other file formats. */
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { expect as baseExpect, test, type Page } from '@playwright/test'
import type {} from './harness'

// Software WebGL draws slowly, and the gallery draws beside the preview.
const expect = baseExpect.configure({ timeout: 60_000 })

test.beforeEach(({ page }) => page.addInitScript(() => localStorage.setItem('portraitator-cutout', 'off')))

const file = fileURLToPath(new URL('../../../public/samples/studio-suit.jpg', import.meta.url))
const artwork = (page: Page) => page.getByTestId('artwork')
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const dialog = (page: Page) => page.getByRole('dialog')
const track = (page: Page) => page.getByRole('slider', { name: 'Time' })
const radio = (page: Page, name: string) => page.getByRole('radio', { name, exact: true })
const moving = (page: Page, name: string) => page.getByRole('list', { name: 'Moving effects' }).getByRole('switch', { name, exact: true })
const section = (page: Page, name: string) => page.getByRole('tab', { name: new RegExp(`^${name}`) }).click()
const node = (page: Page, name: string) => page.locator(`.react-flow__node[aria-label="${name}"]`)
const preview = (page: Page, branch: number) => page.getByRole('img', { name: `Preview, Branch ${branch}` })
const shown = (page: Page, branch: number) => preview(page, branch).evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL())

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

/** The picture of a branch is there, and is drawn anew as time passes. */
async function moves(page: Page, branch: number) {
  await expect(preview(page, branch)).toBeVisible()
  const first = await shown(page, branch)
  await expect.poll(() => shown(page, branch)).not.toBe(first)
}

async function addBranch(page: Page) {
  await button(page, 'Add node').click()
  await page.getByRole('menuitem', { name: 'New branch', exact: true }).hover()
  await page.getByRole('menuitem', { name: 'Print', exact: true }).hover()
  await page.getByRole('menuitem', { name: 'Halftone dots', exact: true }).click()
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

test('draws the branches of a Flow opened while a motion plays, and one added then', async ({ page }) => {
  await open(page)
  await play(page)
  await button(page, 'Flow').click()
  await moves(page, 1)
  await expect(button(page, 'Pause')).toBeVisible()
  await addBranch(page)
  await expect(preview(page, 2)).toBeVisible()
  await expect(node(page, 'Output, branch 2').getByTestId('preview')).toHaveAttribute('aria-busy', 'false')
  await moves(page, 1)
})

test('keeps Flow playing through another photo, and stands on its picture when paused', async ({ page }) => {
  await open(page)
  await play(page)
  await button(page, 'Flow').click()
  await moves(page, 1)
  const before = await preview(page, 1).evaluate((canvas: HTMLCanvasElement) => canvas.height / canvas.width)
  await page.getByLabel('Photo file').setInputFiles(file)
  await expect.poll(() => preview(page, 1).evaluate((canvas: HTMLCanvasElement) => canvas.height / canvas.width)).not.toBe(before)
  await moves(page, 1)
  await button(page, 'Pause').click()
  await page.waitForTimeout(1000)
  const stood = await shown(page, 1)
  await page.waitForTimeout(500)
  expect(await shown(page, 1)).toBe(stood)
})

test('stops at a frame of Flow that cannot be drawn, says why once, and plays again once it can', async ({ page }) => {
  let failures = 0
  page.on('console', (message) => void (message.text().startsWith('A branch could not be drawn') && failures++))
  await open(page)
  await play(page)
  await button(page, 'Flow').click()
  await moves(page, 1)
  const characters = page.getByRole('textbox', { name: 'Custom characters, light to dense' })
  await characters.fill('漢')
  await characters.press('Enter')
  await expect(page.getByText(/The preview could not be drawn/).first()).toBeVisible()
  await expect(button(page, 'Play')).toBeVisible()
  await page.waitForTimeout(1500)
  // The frame that failed, and the still picture asked for after it.
  expect(failures).toBeLessThanOrEqual(2)
  await characters.fill('')
  await characters.press('Enter')
  await expect(page.getByText(/The preview could not be drawn/)).toHaveCount(0)
  await button(page, 'Play').click()
  await moves(page, 1)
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

test('offers to draw a branch of Flow again after its preview failed', async ({ page }) => {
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
  const output = node(page, 'Output, branch 1')
  await expect(output.getByRole('alert')).toContainText('The preview could not be drawn. Forced failure')
  await expect(preview(page, 1)).toHaveCount(0)
  const box = () => output.getByTestId('preview').evaluate((each: HTMLElement) => [each.offsetWidth, each.offsetHeight])
  const before = await box()
  const again = output.getByRole('button', { name: 'Try again' })
  await again.focus()
  await page.keyboard.press('Enter')
  await expect(preview(page, 1)).toBeVisible()
  await expect(output.getByRole('alert')).toHaveCount(0)
  await expect(again).toHaveCount(0)
  expect(await box()).toEqual(before)
})

test('leaves Space alone while cropping, for a held key, and on a node of Flow', async ({ page }) => {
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

  await button(page, 'Flow').click()
  await node(page, 'Output, branch 1').focus()
  await page.keyboard.press('Space')
  await page.waitForTimeout(500)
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
