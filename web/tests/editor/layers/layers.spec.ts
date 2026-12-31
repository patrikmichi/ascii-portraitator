import AxeBuilder from '@axe-core/playwright'
import { expect as baseExpect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

// Software WebGL draws slowly, and the gallery draws beside the preview.
const expect = baseExpect.configure({ timeout: 60_000 })

test.beforeEach(({ page }) => page.addInitScript(() => localStorage.setItem('portraitator-cutout', 'off')))

const artwork = (page: Page) => page.getByTestId('artwork')
const pixels = (page: Page) => artwork(page).evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL())
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const section = (page: Page, name: string) => page.getByRole('tab', { name: new RegExp(`^${name}`) }).click()
const rows = (page: Page) => page.getByRole('list', { name: 'Layers' }).locator('button[aria-keyshortcuts]')
const names = (page: Page) => rows(page).locator('[title]').allInnerTexts()
const look = (page: Page, name: string) => page.getByRole('radio', { name, exact: true })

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
  await section(page, 'Layers')
}

async function addLayer(page: Page) {
  await button(page, 'Add layer').click()
  await page.getByRole('menuitem', { name: 'Style' }).click()
  await expect(page.getByRole('menu')).toHaveCount(0)
}

/** Adds a layer and draws it as another look, which tells it from the one below. */
async function addAs(page: Page, name: string) {
  const before = await settled(page)
  await addLayer(page)
  await look(page, name).click()
  await redrawn(page, before)
}

async function menu(page: Page, layer: string, item: string) {
  await button(page, `${layer} menu`).first().click()
  await page.getByRole('menuitem', { name: item }).click()
  // The next menu is opened only once this one has left, whose items would be found beside its own.
  await expect(page.getByRole('menu')).toHaveCount(0)
}

test('asks for the look of a new layer, and gives it to that layer alone', async ({ page }) => {
  await open(page)
  const [first] = await names(page)
  const one = await settled(page)
  await addLayer(page)
  await expect(rows(page)).toHaveCount(2)
  await expect(page.getByText('Choose a look for this layer')).toBeVisible()
  expect(await names(page)).toEqual([`${first} 2`, first])
  await look(page, 'Braille cyan').click()
  await redrawn(page, one)
  await expect(page.getByText('Choose a look for this layer')).toHaveCount(0)
  await expect(page.getByText('Changed layer 2')).toBeVisible()
  expect((await names(page))[1]).toBe(first)
  const two = await pixels(page)
  await button(page, 'Undo').last().click()
  await redrawn(page, two)
  expect(await names(page)).toEqual([`${first} 2`, first])
})

test('takes the whole of a look after all, in one step', async ({ page }) => {
  await open(page)
  await addLayer(page)
  await look(page, 'Braille cyan').click()
  await expect(rows(page)).toHaveCount(2)
  await page.getByRole('button', { name: 'Use whole look' }).click()
  await expect(rows(page)).toHaveCount(1)
  await button(page, 'Undo').first().click()
  await expect(rows(page)).toHaveCount(2)
})

test('says that a motion replaced the layers right after a look was given to one', async ({ page }) => {
  await open(page)
  await addLayer(page)
  await look(page, 'Braille cyan').click()
  await expect(page.getByText('Changed layer 2')).toBeVisible()
  await section(page, 'Animation')
  await look(page, 'Shimmering ASCII').click()
  const told = page.getByText('Replaced the layers')
  await expect(told).toBeVisible()
  // A message taken back at once would still be fading out here.
  await page.waitForTimeout(1000)
  await expect(told).toBeVisible()
})

test('moves layers by key, menu and handle, each move a step that undo takes back', async ({ page }) => {
  await open(page)
  await addAs(page, 'Braille cyan')
  const before = await names(page)
  const picture = await settled(page)
  await rows(page).first().focus()
  await page.keyboard.press('Alt+ArrowDown')
  await expect(rows(page).nth(1)).toBeFocused()
  expect(await names(page)).toEqual([before[1], before[0]])
  await redrawn(page, picture)
  await page.keyboard.press('Alt+ArrowUp')
  await expect(rows(page).first()).toBeFocused()
  await expect.poll(() => pixels(page)).toBe(picture)

  await menu(page, before[1]!, 'Move up')
  expect(await names(page)).toEqual([before[1], before[0]])
  await button(page, 'Undo').first().click()
  await expect.poll(() => names(page)).toEqual(before)

  const handle = (await page.getByTestId('handle').first().boundingBox())!
  const row = (await page.getByRole('listitem').filter({ has: page.getByTestId('handle') }).first().boundingBox())!
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2)
  await page.mouse.down()
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2 + row.height, { steps: 5 })
  await page.mouse.up()
  await expect.poll(() => names(page)).toEqual([before[1], before[0]])
  await button(page, 'Undo').first().click()
  await expect.poll(() => names(page)).toEqual(before)
})

test('leaves the picture as it was when a hidden bottom layer is deleted', async ({ page }) => {
  await open(page)
  await addAs(page, 'Braille cyan')
  const [top, bottom] = await names(page)
  const both = await settled(page)
  await button(page, `Hide ${bottom}`).click()
  const hidden = await redrawn(page, both)
  await expect(rows(page).nth(1)).toContainText('Hidden')
  await menu(page, bottom!, 'Delete')
  await expect(rows(page)).toHaveCount(1)
  expect(await names(page)).toEqual([top])
  expect(await settled(page)).toBe(hidden)
})

test('renames, duplicates up to four layers and keeps the last', async ({ page }) => {
  await open(page)
  const [first] = await names(page)
  await button(page, `${first} menu`).click()
  await expect(page.getByRole('menuitem', { name: 'Delete' })).toBeDisabled()
  await page.getByRole('menuitem', { name: 'Rename' }).click()
  const name = page.getByRole('textbox', { name: 'Layer name' })
  await expect(name).toBeFocused()
  await name.fill('Outline')
  await name.press('Enter')
  await expect(rows(page).first()).toBeFocused()
  for (let count = 1; count < 4; count++) {
    await menu(page, (await names(page))[0]!, 'Duplicate')
    await expect(rows(page)).toHaveCount(count + 1)
  }
  expect(await names(page)).toEqual(['Outline', 'Outline', 'Outline', 'Outline'])
  await button(page, 'Add layer').click()
  await expect(page.getByRole('menuitem', { name: /^Style/ })).toHaveAttribute('aria-disabled', 'true')
  await expect(page.getByRole('menuitem', { name: /^Style/ })).toContainText('Four at most')
  await expect(page.getByRole('menuitem', { name: /^Text/ })).not.toHaveAttribute('aria-disabled', 'true')
})

test('keeps the background in one place, which Style links to', async ({ page }) => {
  // A background of its own shows behind a cutout alone.
  await page.addInitScript(() => localStorage.setItem('portraitator-cutout', 'on'))
  await open(page)
  await section(page, 'Style')
  await page.getByRole('button', { name: /^Background/ }).click()
  await expect(page.getByRole('tab', { name: 'Layers' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('combobox', { name: 'Mode', exact: true })).toBeVisible()
  const before = await settled(page)
  await page.getByRole('combobox', { name: 'Mode', exact: true }).click()
  await page.getByRole('option', { name: 'Color', exact: true }).click()
  await page.getByRole('button', { name: /^Background color: / }).click()
  const picker = page.getByRole('dialog', { name: 'Background color' }).getByRole('textbox')
  await picker.fill('#FFFFFF')
  await picker.press('Enter')
  await page.keyboard.press('Escape')
  await redrawn(page, before)
  await section(page, 'Style')
  await expect(page.getByRole('button', { name: /^Background.*Color/ })).toBeVisible()
})

test('writes the text of the layer that is chosen for it', async ({ page }) => {
  await open(page)
  await addAs(page, 'Braille cyan')
  await button(page, 'Export').click()
  await button(page, 'Text').click()
  const download = async () => {
    const [file] = await Promise.all([page.waitForEvent('download'), button(page, 'Download').click()])
    return { name: file.suggestedFilename(), text: await readFile(await file.path(), 'utf8') }
  }
  const top = await download()
  expect(top.name).toContain('braille')
  expect(top.text).toMatch(/[⠁-⣿]/)
  await page.getByRole('radio', { name: /^1 · / }).or(page.getByRole('button', { name: /^1 · / })).click()
  const bottom = await download()
  expect(bottom.name).not.toContain('braille')
  expect(bottom.text).not.toMatch(/[⠁-⣿]/)
})

test('comes back to the layers while the background is chosen for a new one', async ({ page }) => {
  await open(page)
  await addLayer(page)
  await page.getByRole('button', { name: /^Background/ }).click()
  await section(page, 'Style')
  await section(page, 'Layers')
  await expect(rows(page)).toHaveCount(2)
  await rows(page).first().click()
  await expect(page.getByText('Choose a look for this layer')).toBeInViewport()
})

const toasted = (page: Page) => page.locator('[data-sonner-toast]')

test('offers to undo a look only where it made a step, and only until the next one', async ({ page }) => {
  await open(page)
  await addLayer(page)
  // The new layer is drawn as the look below it already.
  await look(page, 'Classic ASCII').click()
  await expect(toasted(page)).toContainText('Layer 2 has this look')
  await expect(toasted(page).getByRole('button', { name: 'Undo' })).toHaveCount(0)
  await look(page, 'Braille cyan').click()
  await expect(toasted(page).getByRole('button', { name: 'Undo' })).toBeVisible()
  await section(page, 'Crop')
  await page.getByRole('combobox', { name: 'Aspect ratio' }).click()
  await page.getByRole('option', { name: 'Square, 1:1' }).click()
  // Well before it would leave by itself.
  await expect(toasted(page)).toHaveCount(0, { timeout: 2000 })
})

test('draws the layer added over a photo with transparency of its own', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('portraitator-cutout', 'on'))
  await open(page)
  const url = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 320
    canvas.getContext('2d')!.fillRect(80, 80, 160, 240)
    return canvas.toDataURL()
  })
  await page.getByLabel('Photo file').setInputFiles({ name: 'cut.png', mimeType: 'image/png', buffer: Buffer.from(url.split(',')[1]!, 'base64') })
  await expect(page.getByRole('group', { name: 'Canvas, cut.png' })).toBeVisible()
  const before = await settled(page)
  await addLayer(page)
  await look(page, 'Braille cyan').click()
  await redrawn(page, before)
})

test('does not offer SVG that the cutout on its way will take back', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('portraitator-cutout', 'on'))
  await open(page)
  // Text has an SVG form, which the halftone behind the person does not.
  await look(page, 'Classic ASCII').click()
  await addLayer(page)
  await look(page, 'Halftone sunshine').click()
  await expect(rows(page).first()).toContainText('Background')
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  await page.route('**/models/modnet-fp16-*.onnx', async (route) => {
    await held
    await route.continue()
  })
  await page.getByLabel('Photo file').setInputFiles(fileURLToPath(new URL('../../../public/samples/studio-suit.jpg', import.meta.url)))
  await expect(page.getByRole('group', { name: 'Canvas, studio-suit.jpg' })).toBeVisible()
  // A choice of look is asking for a picture before the cutout is there.
  await look(page, 'Halftone sunshine').click()
  await button(page, 'Export').click()
  await expect(button(page, 'SVG')).toBeDisabled()
  release()
})

test('judges the contrast by the layers that are drawn', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('portraitator-cutout', 'on'))
  await open(page)
  // Light marks, which a white background hides.
  await look(page, 'Classic ASCII').click()
  const [first] = await names(page)
  await page.getByRole('button', { name: /^Background/ }).click()
  await page.getByRole('combobox', { name: 'Mode', exact: true }).click()
  await page.getByRole('option', { name: 'Color', exact: true }).click()
  await page.getByRole('button', { name: /^Background color: / }).click()
  const picker = page.getByRole('dialog', { name: 'Background color' }).getByRole('textbox')
  await picker.fill('#FFFFFF')
  await picker.press('Enter')
  await page.keyboard.press('Escape')
  const notice = page.getByText('The artwork is hard to see against this background.')
  await expect(notice).toBeVisible()
  await addLayer(page)
  await look(page, 'Braille on white').click()
  await button(page, `Hide ${first}`).click()
  await page.getByRole('button', { name: /^Background/ }).click()
  await expect(notice).toHaveCount(0)
})

for (const [width, height] of [
  [1440, 900],
  [900, 700],
  [390, 844],
] as const) {
  test(`has no serious accessibility problem with layers at ${width}×${height}, in both themes`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await open(page)
    await addLayer(page)
    for (let theme = 0; theme < 2; theme++) {
      await page.evaluate(() => Promise.all(document.getAnimations().map((each) => each.finished.catch(() => {}))))
      const { violations } = await new AxeBuilder({ page }).analyze()
      expect(violations.filter(({ impact }) => impact === 'serious' || impact === 'critical').map(({ id, nodes }) => `${id}: ${nodes.map((node) => node.target.join(' ')).join(', ')}`)).toEqual([])
      // The theme's button leaves the top bar of a phone, whose settings the browser's keeps.
      if (width < 500) break
      await page.getByRole('button', { name: /^Switch to (light|dark) theme$/ }).click()
    }
  })
}

test('brings the note about a new layer into sight on a phone, and nothing else moves', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await expect(artwork(page)).toBeVisible()
  await settled(page)
  const note = page.getByRole('note')
  const top = (await note.boundingBox())!.y
  await section(page, 'Layers')
  await addLayer(page)
  await expect(page.getByText('Choose a look for this layer')).toBeInViewport({ ratio: 1 })
  expect((await note.boundingBox())!.y).toBe(top)
})

test('makes a text on the cutout on its way, without taking the editor down', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('portraitator-cutout', 'on'))
  await open(page)
  // Only the layer behind the person has a text form.
  await look(page, 'Halftone sunshine').click()
  await addLayer(page)
  await look(page, 'Classic ASCII').click()
  await expect(rows(page).first()).toContainText('Background')
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  await page.route('**/models/modnet-fp16-*.onnx', async (route) => {
    await held
    await route.continue()
  })
  await page.getByLabel('Photo file').setInputFiles(fileURLToPath(new URL('../../../public/samples/studio-suit.jpg', import.meta.url)))
  await expect(page.getByRole('group', { name: 'Canvas, studio-suit.jpg' })).toBeVisible()
  // A choice of look is asking for a picture before the cutout is there.
  await rows(page).nth(1).click()
  await look(page, 'Halftone sunshine').click()
  await button(page, 'Export').click()
  await button(page, 'Text').click()
  await expect(button(page, 'Text')).toHaveAttribute('aria-pressed', 'true')
  const written = Promise.all([page.waitForEvent('download'), button(page, 'Download').click()])
  release()
  const [file] = await written
  expect(file.suggestedFilename()).toContain('ascii')
})

test('shuffles the look of a layer again and again, wherever the layer is', async ({ page }) => {
  await open(page)
  await addAs(page, 'Braille cyan')
  const style = (await names(page))[0]!
  for (let time = 0; time < 4; time++) {
    await button(page, 'Shuffle').click()
    await expect(toasted(page).or(page.getByRole('status').filter({ hasText: 'Shuffled layer 2' })).first()).toBeAttached()
    await settled(page)
    expect((await names(page))[0]).toBe(style)
  }
  await menu(page, style, 'Move down')
  for (let time = 0; time < 3; time++) {
    await button(page, 'Shuffle').click()
    await settled(page)
    expect((await names(page))[1]).toBe(style)
  }
})

test('lets a background layer go back to everything where there is no mask', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('portraitator-cutout', 'on'))
  await open(page)
  await addLayer(page)
  await expect(rows(page).first()).toContainText('Background')
  await section(page, 'Cutout')
  await page.getByRole('switch', { name: 'Cut out person' }).click()
  await section(page, 'Layers')
  await expect(rows(page).first()).toContainText('Needs a cutout')
  await page.getByRole('combobox', { name: 'Area' }).click()
  await expect(page.getByRole('option', { name: 'Subject' })).toHaveAttribute('aria-disabled', 'true')
  await page.getByRole('option', { name: 'Everything' }).click()
  await expect(rows(page).first()).toContainText('Everything')
})

test('says what a layer’s characters lack at the field of that layer', async ({ page }) => {
  await open(page)
  await addLayer(page)
  await section(page, 'Style')
  const characters = page.getByRole('textbox', { name: 'Custom characters, light to dense' })
  await characters.fill(' .漢')
  await characters.press('Enter')
  await expect(characters).toHaveAttribute('aria-invalid', 'true')
  const edited = async (layer: number) => {
    await page.getByRole('combobox', { name: 'Editing layer' }).or(page.getByRole('button', { name: /^\d · / })).first().click()
    await page.getByRole('option', { name: new RegExp(`^${layer} · `) }).or(page.getByRole('button', { name: new RegExp(`^${layer} · `) })).first().click()
  }
  await edited(1)
  await expect(characters).toHaveAttribute('aria-invalid', 'false')
  await edited(2)
  await expect(characters).toHaveAttribute('aria-invalid', 'true')
})

test('adds a layer with the look of the chosen one', async ({ page }) => {
  await open(page)
  await addAs(page, 'Braille cyan')
  const style = (await names(page))[0]!
  await addLayer(page)
  await expect(rows(page)).toHaveCount(3)
  expect((await names(page))[0]).toContain(style)
})

test('keeps only so many previews of layers, and closes the others', async ({ page }) => {
  await page.addInitScript(() => {
    const painted = new Set<ImageBitmap>()
    const draw = CanvasRenderingContext2D.prototype.drawImage as (...args: unknown[]) => void
    CanvasRenderingContext2D.prototype.drawImage = function (this: CanvasRenderingContext2D, ...args: unknown[]) {
      if (this.canvas.dataset.thumbnail?.startsWith('layer ')) painted.add(args[0] as ImageBitmap)
      draw.apply(this, args)
    } as typeof CanvasRenderingContext2D.prototype.drawImage
    Object.assign(window, { painted })
  })
  await open(page)
  const drawn = () => page.evaluate(() => (window as unknown as { painted: Set<ImageBitmap> }).painted.size)
  const looks = page.locator('[aria-label="Looks"] [role="radio"]')
  for (let index = 1; index <= 40; index++) {
    const before = await drawn()
    await looks.nth(index).click()
    await expect.poll(drawn).toBeGreaterThan(before)
  }
  const painted = () =>
    page.evaluate(() => {
      const all = [...(window as unknown as { painted: Set<ImageBitmap> }).painted]
      return { all: all.length, closed: all.filter((each) => !each.width).length, last: all.at(-1)!.width }
    })
  const { all, closed, last } = await painted()
  expect(all).toBeGreaterThan(30)
  expect(all - closed).toBeLessThanOrEqual(25)
  expect(last).toBeGreaterThan(0)
})
