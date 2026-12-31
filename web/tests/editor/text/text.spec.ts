import AxeBuilder from '@axe-core/playwright'
import { devices, expect as baseExpect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'

// Software WebGL draws slowly, and the gallery draws beside the preview.
const expect = baseExpect.configure({ timeout: 60_000 })

test.beforeEach(({ page }) => page.addInitScript(() => localStorage.setItem('portraitator-cutout', 'off')))

const artwork = (page: Page) => page.getByTestId('artwork')
const pixels = (page: Page) => artwork(page).evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL())
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const section = (page: Page, name: string) => page.getByRole('tab', { name: new RegExp(`^${name}`) }).click()
const frames = (page: Page) => page.locator('[data-text]')
const words = (page: Page) => page.getByRole('textbox', { name: 'Words' })
const texts = (page: Page) => page.getByRole('list', { name: 'Texts' }).locator('button[aria-keyshortcuts]')
const undo = (page: Page) => button(page, 'Undo').first().click()

/** The picture once nothing is being drawn. */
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

/** Where a text's frame has its middle, as shares of the picture. */
async function place(page: Page, index = 0) {
  const frame = (await frames(page).nth(index).boundingBox())!
  const picture = (await artwork(page).boundingBox())!
  return { x: (frame.x + frame.width / 2 - picture.x) / picture.width, y: (frame.y + frame.height / 2 - picture.y) / picture.height }
}

async function add(page: Page, content: string) {
  await page.keyboard.press('t')
  await expect(words(page)).toBeFocused()
  await page.keyboard.type(content)
}

test('adds, writes, moves and deletes a text by keyboard alone', async ({ page }) => {
  await open(page)
  const bare = await settled(page)
  await add(page, 'Hello')
  await expect(words(page)).toHaveValue('Hello')
  await expect(page.getByRole('heading', { name: 'Text: Hello' })).toBeVisible()
  const written = await redrawn(page, bare)

  await page.keyboard.press('Escape')
  await expect(frames(page)).toBeFocused()
  const before = await place(page)
  // A run of presses is one step.
  await page.keyboard.down('ArrowRight')
  await page.keyboard.down('ArrowRight')
  await page.keyboard.up('ArrowRight')
  await expect.poll(async () => (await place(page)).x).toBeCloseTo(before.x + 0.02, 2)
  await page.keyboard.press('Shift+ArrowUp')
  await expect.poll(async () => (await place(page)).y).toBeCloseTo(before.y - 0.1, 2)
  await redrawn(page, written)
  await undo(page)
  await expect.poll(async () => (await place(page)).y).toBeCloseTo(before.y, 2)
  await undo(page)
  await expect.poll(async () => (await place(page)).x).toBeCloseTo(before.x, 2)

  await frames(page).focus()
  await page.keyboard.press('Backspace')
  await expect(frames(page)).toHaveCount(0)
  await expect.poll(() => pixels(page)).toBe(bare)
  await page.getByRole('listitem').filter({ hasText: 'Deleted text' }).getByRole('button', { name: 'Undo' }).click()
  await expect(frames(page)).toHaveCount(1)
  await expect.poll(() => pixels(page)).toBe(written)

  await frames(page).focus()
  await page.keyboard.press('Enter')
  await expect(words(page)).toBeFocused()
  // Writing from one visit to the field to the next is one step, and letters in it are only letters.
  await page.keyboard.type('t')
  await expect(words(page)).toHaveValue('t')
  await expect(frames(page)).toHaveCount(1)
  await words(page).blur()
  await undo(page)
  await expect(words(page)).toHaveValue('Hello')
})

test('moves, sizes and turns a text by pointer, each drag one step', async ({ page }) => {
  await open(page)
  await add(page, 'Hello')
  await page.keyboard.press('Escape')
  const start = await place(page)
  const picture = (await artwork(page).boundingBox())!
  const frame = (await frames(page).boundingBox())!
  const [x, y] = [frame.x + frame.width / 2, frame.y + frame.height / 2]

  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 40, y - picture.height * 0.2, { steps: 8 })
  await page.mouse.up()
  await expect.poll(async () => (await place(page)).y).toBeCloseTo(start.y - 0.2, 1)
  await undo(page)
  await expect.poll(() => place(page)).toEqual(start)

  // Near the middle it is drawn to it, and a line says so.
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 60, y, { steps: 4 })
  await page.mouse.move(picture.x + picture.width / 2 + 3, picture.y + picture.height / 2 - 2, { steps: 4 })
  await expect(page.getByTestId('guide')).toHaveCount(2)
  await page.mouse.up()
  await expect(page.getByTestId('guide')).toHaveCount(0)
  await expect.poll(async () => (await place(page)).x).toBeCloseTo(0.5, 3)

  await section(page, 'Style')
  const size = page.getByRole('textbox', { name: 'Text size value' })
  const was = Number(await size.inputValue())
  const handle = (await page.getByTestId('size-handle').boundingBox())!
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2)
  await page.mouse.down()
  await page.mouse.move(handle.x + 80, handle.y + 40, { steps: 6 })
  await page.mouse.up()
  await expect.poll(async () => Number(await size.inputValue())).toBeGreaterThan(was)
  await undo(page)
  await expect(size).toHaveValue(String(was))

  const turn = (await page.getByTestId('turn-handle').boundingBox())!
  const box = (await frames(page).boundingBox())!
  const [cx, cy] = [box.x + box.width / 2, box.y + box.height / 2]
  await page.mouse.move(turn.x + turn.width / 2, turn.y + turn.height / 2)
  await page.mouse.down()
  await page.mouse.move(cx + 100, cy, { steps: 6 })
  await page.mouse.up()
  await expect(page.getByRole('textbox', { name: 'Rotation value' })).toHaveValue('90')
  await undo(page)
  await expect(page.getByRole('textbox', { name: 'Rotation value' })).toHaveValue('0')

  // A press beside the text lets it go, and the style's settings are back.
  await page.mouse.click(picture.x + 10, picture.y + 10)
  await expect(frames(page)).toHaveAttribute('aria-pressed', 'false')
  await expect(page.getByRole('textbox', { name: 'Detail value' })).toBeVisible()
  await frames(page).dblclick()
  await expect(words(page)).toBeFocused()
})

test('lists texts over the layers, and reorders, hides and edits them', async ({ page }) => {
  await open(page)
  await section(page, 'Layers')
  for (const content of ['First', 'Second']) {
    await button(page, 'Add layer').click()
    await page.getByRole('menuitem', { name: 'Text' }).click()
    await expect(words(page)).toBeFocused()
    await page.keyboard.type(content)
    await words(page).blur()
    await section(page, 'Layers')
  }
  const names = () => texts(page).locator('[title]').allInnerTexts()
  expect(await names()).toEqual(['Second', 'First'])
  await expect(texts(page).first()).toContainText('Plain')
  await texts(page).first().focus()
  await page.keyboard.press('Alt+ArrowDown')
  await expect(texts(page).nth(1)).toBeFocused()
  expect(await names()).toEqual(['First', 'Second'])

  await texts(page).nth(1).click()
  await expect(texts(page).nth(1)).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('list', { name: 'Layers' }).locator('[aria-pressed="true"]')).toHaveCount(0)
  await expect(button(page, 'Edit text')).toBeVisible()
  await expect(page.getByRole('slider', { name: 'Opacity' })).toBeVisible()
  const before = await settled(page)
  await button(page, 'Hide Second').click()
  await redrawn(page, before)
  await button(page, 'Show Second').click()
  await button(page, 'Edit text').click()
  await expect(words(page)).toHaveValue('Second')
  await section(page, 'Layers')
  await page.getByRole('list', { name: 'Layers' }).locator('button[aria-keyshortcuts]').click()
  await section(page, 'Style')
  await expect(page.getByRole('textbox', { name: 'Detail value' })).toBeVisible()

  const results = await new AxeBuilder({ page }).include('#settings').analyze()
  expect(results.violations).toEqual([])
})

test('keeps the texts over another look, until everything is reset', async ({ page }) => {
  await open(page)
  await add(page, 'Kept')
  await words(page).blur()
  const before = await settled(page)
  await page.getByRole('radio', { name: 'Braille cyan', exact: true }).click()
  await redrawn(page, before)
  await expect(frames(page)).toHaveCount(1)
  await button(page, 'Main menu').click()
  await page.getByRole('menuitem', { name: 'Reset everything' }).click()
  await expect(frames(page)).toHaveCount(0)
})

test('takes its texts into a saved look, a copied one and the files', async ({ page }) => {
  await open(page)
  await add(page, 'Carried')
  await words(page).blur()
  await button(page, 'Save look').click()
  await page.getByRole('dialog').getByRole('textbox').fill('With words')
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click()
  await frames(page).focus()
  await page.keyboard.press('Delete')
  await expect(frames(page)).toHaveCount(0)
  await page.getByRole('button', { name: /^Which looks/ }).click()
  await page.getByRole('menuitemradio', { name: 'Saved' }).click()
  await page.getByRole('radio', { name: 'With words', exact: true }).click()
  await expect(frames(page)).toHaveAccessibleName('Text Carried')

  await button(page, 'Export').click()
  const file = async () => {
    const [download] = await Promise.all([page.waitForEvent('download'), button(page, 'Download').click()])
    return readFile(await download.path(), 'utf8')
  }
  await button(page, 'SVG').click()
  const written = await file()
  await page.keyboard.press('Escape')
  await frames(page).focus()
  await page.keyboard.press('Delete')
  await button(page, 'Export').click()
  await button(page, 'SVG').click()
  expect((await file()).length).toBeLessThan(written.length)
  await page.keyboard.press('Escape')
  await undo(page)

  // Run on this computer, the editor shares the look itself, as a link to it would open nowhere else.
  await button(page, 'Share').click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('words of your texts are in it')
  const copied = await dialog.getByRole('textbox', { name: 'Look', exact: true }).inputValue()
  await page.keyboard.press('Escape')
  await frames(page).focus()
  await page.keyboard.press('Delete')
  await expect(frames(page)).toHaveCount(0)
  await button(page, 'Share').click()
  await dialog.getByRole('textbox', { name: 'Look to import' }).fill(copied)
  await dialog.getByRole('button', { name: 'Import look' }).click()
  await expect(frames(page)).toHaveAccessibleName('Text Carried')
})

test('leads back to the style by Done, and keeps its handles on the frame and in the picture', async ({ page }) => {
  await open(page)
  await add(page, 'Hello')
  await button(page, 'Done').click()
  await expect(page.getByRole('textbox', { name: 'Detail value' })).toBeVisible()
  await expect(frames(page)).toHaveAttribute('aria-pressed', 'false')

  await frames(page).focus()
  const middle = async (id: string) => {
    const box = (await page.getByTestId(id).boundingBox())!
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  }
  const frame = () => frames(page).boundingBox().then((box) => box!)
  const at = await frame()
  const size = await middle('size-handle')
  expect(Math.abs(size.x - at.x - at.width)).toBeLessThan(2)
  expect(Math.abs(size.y - at.y - at.height)).toBeLessThan(2)
  expect((await middle('turn-handle')).y).toBeLessThan(at.y)
  // At the top of the picture there is no room above.
  for (let step = 0; step < 6; step++) await page.keyboard.press('Shift+ArrowUp')
  await expect.poll(async () => (await middle('turn-handle')).y > (await frame()).y + (await frame()).height).toBe(true)
})

test('makes a text large enough to be read in the picture style, and says when it is not', async ({ page }) => {
  await open(page)
  await add(page, 'Ada')
  const size = page.getByRole('textbox', { name: 'Text size value' })
  const note = page.getByText('Larger text or more detail reads better')
  await expect(size).toHaveValue('10')
  await button(page, 'In picture style').click()
  await expect.poll(async () => Number(await size.inputValue())).toBeGreaterThan(15)
  const raised = await size.inputValue()
  await expect(note).toHaveCount(0)
  await undo(page)
  await expect(size).toHaveValue('10')
  await expect(button(page, 'Plain')).toHaveAttribute('aria-pressed', 'true')
  await button(page, 'Redo').first().click()
  await button(page, 'Plain').click()
  await expect(size).toHaveValue(raised)
  await button(page, 'In picture style').click()
  await size.fill('5')
  await size.press('Enter')
  await expect(note).toBeVisible()
  await size.fill(raised)
  await size.press('Enter')
  await expect(note).toHaveCount(0)

  // A style with columns enough leaves the text as it is.
  await button(page, 'Plain').click()
  await size.fill('10')
  await size.press('Enter')
  await button(page, 'Done').click()
  await page.getByRole('radio', { name: 'Screenprint', exact: true }).click()
  await frames(page).focus()
  await section(page, 'Style')
  await button(page, 'In picture style').click()
  await expect(size).toHaveValue('10')
  await expect(note).toHaveCount(0)
})

test('makes a text large enough in one step, also when its font arrives after the choice', async ({ page }) => {
  let arrive = () => {}
  const held = new Promise<void>((done) => (arrive = done))
  await page.route('**/fonts/Inter-Bold.ttf', async (route) => {
    await held
    await route.continue()
  })
  await open(page)
  await page.keyboard.press('t')
  await expect(words(page)).toBeFocused()
  const size = page.getByRole('textbox', { name: 'Text size value' })
  await button(page, 'In picture style').click()
  await expect(button(page, 'In picture style')).toHaveAttribute('aria-pressed', 'true')
  await expect(size).toHaveValue('10')
  arrive()
  await expect.poll(async () => Number(await size.inputValue())).toBeGreaterThan(15)
  await undo(page)
  await expect(size).toHaveValue('10')
  await expect(button(page, 'Plain')).toHaveAttribute('aria-pressed', 'true')
})

test('names the letters a font lacks, and keeps out those no text can hold', async ({ page }) => {
  await open(page)
  await add(page, 'a☃')
  // Under the field. The stage says it too, once it has tried to draw the text.
  await expect(page.getByText('Inter has no "☃".')).toBeVisible()
  await words(page).fill('ab שלום')
  await expect(words(page)).toHaveValue('ab ')
  await expect(page.getByText(/^Inter has no .*ש/)).toBeVisible()
})

test.describe('by touch on a phone', () => {
  const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch } = devices['Pixel 7']
  test.use({ viewport, userAgent, deviceScaleFactor, isMobile, hasTouch })

  test('adds a text from the layers and moves and turns it by finger', async ({ page }) => {
    await open(page)
    await expect(button(page, 'Add text')).toBeHidden()
    await section(page, 'Layers')
    await button(page, 'Add layer').tap()
    await page.getByRole('menuitem', { name: 'Text' }).tap()
    await expect(words(page)).toBeFocused()
    const field = (await words(page).boundingBox())!
    expect(field.y + field.height).toBeLessThanOrEqual(page.viewportSize()!.height)
    await words(page).blur()
    await frames(page).scrollIntoViewIfNeeded()
    const chosen = (await frames(page).boundingBox())!
    const dot = (await page.getByTestId('size-handle').locator('span').boundingBox())!
    expect(Math.abs(dot.x + dot.width / 2 - chosen.x - chosen.width)).toBeLessThan(2)
    expect(Math.abs(dot.y + dot.height / 2 - chosen.y - chosen.height)).toBeLessThan(2)
    for (const handle of ['size-handle', 'turn-handle']) {
      const box = (await page.getByTestId(handle).boundingBox())!
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(43)
    }
    const finger = await page.context().newCDPSession(page)
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x?: number, y?: number) =>
      finger.send('Input.dispatchTouchEvent', { type, touchPoints: x === undefined ? [] : [{ x, y: y! }] })
    const start = await place(page)
    const frame = (await frames(page).boundingBox())!
    const [x, y] = [frame.x + frame.width / 2, frame.y + frame.height / 2]
    await touch('touchStart', x, y)
    for (let step = 1; step <= 8; step++) await touch('touchMove', x, y - step * 8)
    await touch('touchEnd')
    await expect.poll(async () => (await place(page)).y).toBeLessThan(start.y - 0.1)
    await undo(page)
    await expect.poll(async () => (await place(page)).y).toBeCloseTo(start.y, 2)
  })
})
