import { readFile } from 'node:fs/promises'
import AxeBuilder from '@axe-core/playwright'
import { expect as baseExpect, test, type Locator, type Page } from '@playwright/test'
import { fileURLToPath } from 'node:url'

// Software WebGL draws slowly, and the gallery draws beside the preview.
const expect = baseExpect.configure({ timeout: 60_000 })

const portrait = fileURLToPath(new URL('../../public/samples/grey-studio.jpg', import.meta.url))

// The editor itself is tried on whole photos; the cutout has specs of its own.
test.beforeEach(({ page }) =>
  page.addInitScript(() => {
    if (!localStorage.getItem('portraitator-cutout')) localStorage.setItem('portraitator-cutout', 'off')
  }),
)

const artwork = (page: Page) => page.getByTestId('artwork')
const pixels = (page: Page) => artwork(page).evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL())
const card = (page: Page, name: string) => page.getByRole('radio', { name, exact: true })
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const undo = (page: Page) => button(page, 'Undo')
const redo = (page: Page) => button(page, 'Redo')
const detail = (page: Page) => page.getByRole('textbox', { name: 'Detail value' })
/** The heading of the settings, which is the name of the chosen look. */
const lookName = (page: Page) => page.getByRole('complementary').getByRole('heading', { level: 2 })
const stage = (page: Page, photo: string) => page.getByRole('group', { name: `Canvas, ${photo}` })
const looks = (page: Page) => page.getByRole('radiogroup', { name: 'Looks' }).getByRole('radio')

/** Shows one section of the settings. */
const section = (page: Page, name: string) => page.getByRole('tab', { name: new RegExp(`^${name}`) }).click()

const tab = async (page: Page, name: string) => {
  await page.getByRole('button', { name: /^Which looks/ }).click()
  await page.getByRole('menuitemradio', { name, exact: true }).click()
  await expect(page.getByRole('menu')).toHaveCount(0)
}

async function choose(page: Page, field: string, option: string) {
  await page.getByRole('combobox', { name: field, exact: true }).click()
  await page.getByRole('option', { name: option, exact: true }).click()
}

/** The settings of the background, which its row of the layers opens. */
async function background(page: Page) {
  await section(page, 'Layers')
  await page.getByRole('list', { name: 'Layers' }).getByRole('button', { name: /^Background/ }).click()
}

async function chooseMode(page: Page, mode: string) {
  await background(page)
  await choose(page, 'Mode', mode)
}

async function saveLook(page: Page, name: string) {
  await button(page, 'Save look').click()
  await page.getByRole('textbox', { name: 'Name' }).fill(name)
  await button(page, 'Save').click()
}

/** The editor as it opens, on the first sample, with the note about that put away. */
async function openSample(page: Page) {
  await page.goto('/')
  await expect(artwork(page)).toBeVisible()
  await expect(page.locator('[data-thumbnail="look:a-classic"]')).toBeAttached()
  await expect(artwork(page)).toHaveAttribute('aria-busy', 'false')
  await button(page, 'Close').click()
}

/**
 * The track of the Straighten slider, once the Crop section stands alone: the section before it
 * stays in the page for a frame, ahead of it and as wide, which a small machine takes long over.
 */
async function straightenTrack(page: Page) {
  await expect(page.locator('#settings [role="tabpanel"]')).toHaveCount(1)
  const slider = page.locator('[data-slot="slider"]', { has: page.getByRole('slider', { name: 'Straighten' }) })
  // Waits until it stands still and is what a press there would reach.
  await slider.hover()
  return (await slider.locator('[data-slot="slider-track"]').boundingBox())!
}

/** The picture once it differs from `before`. */
async function redrawn(page: Page, before: string): Promise<string> {
  await expect.poll(() => pixels(page)).not.toBe(before)
  return pixels(page)
}

async function seriousProblems(page: Page) {
  const { violations } = await new AxeBuilder({ page }).analyze()
  return violations
    .filter(({ impact }) => impact === 'serious' || impact === 'critical')
    .map(({ id, nodes }) => `${id}: ${nodes.map((node) => node.target.join(' ')).join(', ')}`)
}

const toggleTheme = (page: Page) => page.getByRole('button', { name: /^Switch to (light|dark) theme$/ }).click()

test('opens on the styled sample, with every setting live', async ({ page }) => {
  await page.goto('/')
  await expect(artwork(page)).toBeVisible()
  await expect(stage(page, 'Back light')).toBeVisible()
  const note = page.getByRole('note')
  await expect(note).toContainText('This is a sample. Drop your photo anywhere, or paste it. It stays on this device.')
  await expect(detail(page)).toBeEnabled()
  await expect(undo(page)).toBeDisabled()
  await button(page, 'Samples').click()
  await expect(page.getByRole('button', { name: /^Sample portrait:/ })).toHaveCount(3)
  await page.keyboard.press('Escape')
  await note.getByRole('button', { name: 'Close' }).click()
  await expect(note).toHaveCount(0)
})

test('takes the note about the sample away once a photo is opened', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('note')).toBeVisible()
  await page.getByLabel('Photo file').setInputFiles(portrait)
  await expect(stage(page, 'grey-studio.jpg')).toBeVisible()
  await expect(page.getByRole('note')).toHaveCount(0)
})

test('opens a photo and shows a chosen look without a render button', async ({ page }) => {
  await page.goto('/')
  await page.getByLabel('Photo file').setInputFiles(portrait)
  await expect(artwork(page)).toBeVisible()
  await expect(stage(page, 'grey-studio.jpg')).toBeVisible()
  // The faces are found by now, which the previews wait for and which draw the picture again.
  await expect(page.locator('[data-thumbnail="look:a-classic"]')).toBeAttached()
  await expect(artwork(page)).toHaveAttribute('aria-busy', 'false')
  const first = await pixels(page)
  await card(page, 'Braille on white').click()
  await expect(lookName(page)).toHaveText('Braille on white')
  await redrawn(page, first)
  await expect(page.getByRole('button', { name: /render/i })).toHaveCount(0)
  const longest = await artwork(page).evaluate((canvas: HTMLCanvasElement) => Math.max(canvas.width, canvas.height))
  expect(longest).toBeLessThanOrEqual(1400)
})

test('opens a pasted and a dropped photo', async ({ page }) => {
  await page.goto('/')
  // The editor comes once it is known whether work was kept, a moment after the page.
  await expect(page.getByRole('main')).toBeVisible()
  const give = (type: 'paste' | 'drop', name: string) =>
    page.evaluate(
      async ([type, name]) => {
        const blob = await (await fetch('/samples/curls.jpg')).blob()
        const data = new DataTransfer()
        data.items.add(new File([blob], name!, { type: 'image/jpeg' }))
        const event =
          type === 'paste'
            ? new ClipboardEvent('paste', { clipboardData: data, bubbles: true })
            : new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true })
        document.querySelector('main')!.dispatchEvent(event)
      },
      [type, name],
    )
  await give('paste', 'pasted.jpg')
  await expect(stage(page, 'pasted.jpg')).toBeVisible()
  await give('drop', 'dropped.jpg')
  await expect(stage(page, 'dropped.jpg')).toBeVisible()
})

test('makes a slider drag a single undo step', async ({ page }) => {
  await openSample(page)
  await expect(page.locator('input[type=range][aria-label="Detail"]')).toHaveCount(1)
  const start = await detail(page).inputValue()
  const before = await pixels(page)
  await expect(undo(page)).toBeDisabled()

  const thumb = page.locator('[data-slot=slider-thumb]').first()
  const box = (await thumb.boundingBox())!
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
  await page.mouse.move(x, y)
  await page.mouse.down()
  for (let step = 1; step <= 5; step++) await page.mouse.move(x + step * 12, y)
  await page.mouse.up()
  const dragged = await detail(page).inputValue()
  expect(Number(dragged)).toBeGreaterThan(Number(start))
  await redrawn(page, before)

  await undo(page).click()
  await expect(detail(page)).toHaveValue(start)
  await expect(undo(page)).toBeDisabled()
  await redo(page).click()
  await expect(detail(page)).toHaveValue(dragged)

  await page.keyboard.press('Control+z')
  await expect(detail(page)).toHaveValue(start)
  await page.keyboard.press('Control+Shift+Z')
  await expect(detail(page)).toHaveValue(dragged)
})

test('takes a typed value, refuses one out of range and resets to the default', async ({ page }) => {
  await openSample(page)
  await detail(page).fill('200')
  await detail(page).press('Enter')
  await expect(page.locator('input[type=range][aria-label="Detail"]')).toHaveValue('200')
  await detail(page).fill('9000')
  await detail(page).press('Enter')
  await expect(page.getByText('Enter a whole number from 24 to 320.')).toBeVisible()
  await expect(page.locator('input[type=range][aria-label="Detail"]')).toHaveValue('200')
  await page.getByRole('button', { name: 'Reset Detail' }).click()
  await expect(detail(page)).toHaveValue('100')
  await expect(page.getByRole('button', { name: 'Reset Detail' })).toHaveCount(0)
})

test('compares with the photo through a divider that stays while settings change', async ({ page }) => {
  await openSample(page)
  const original = page.getByTestId('original')
  await expect(original).toBeHidden()
  await button(page, 'Compare').click()
  const divider = page.getByRole('slider', { name: 'Compare divider' })
  await expect(divider).toHaveAttribute('aria-valuenow', '50')
  await expect(original).toBeVisible()
  await expect(page.getByText('Before', { exact: true })).toBeVisible()
  await divider.press('ArrowLeft')
  await expect(divider).toHaveAttribute('aria-valuenow', '48')
  const handle = (await divider.boundingBox())!
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2)
  await page.mouse.down()
  await page.mouse.move(handle.x - 100, handle.y + handle.height / 2, { steps: 5 })
  await page.mouse.up()
  expect(Number(await divider.getAttribute('aria-valuenow'))).toBeLessThan(48)
  const before = await pixels(page)
  await card(page, 'Braille on white').click()
  await redrawn(page, before)
  await expect(divider).toBeVisible()
  await button(page, 'Compare').click()
  await expect(original).toBeHidden()
  await page.keyboard.down('\\')
  await expect(page.getByText('Original photo', { exact: true })).toBeVisible()
  await page.keyboard.up('\\')
  await expect(original).toBeHidden()
})

test('zooms from the top bar and the keyboard, and draws what is in sight sharp', async ({ page }) => {
  await openSample(page)
  const level = page.getByRole('button', { name: /^Zoom level/ })
  const width = async () => (await page.getByTestId('picture').boundingBox())!.width
  const fitted = await width()
  await level.click()
  await page.getByRole('menuitem', { name: '200%' }).click()
  await expect(level).toHaveText('200%')
  expect(await width()).toBeGreaterThan(fitted * 2)
  await expect(page.getByTestId('sharp')).toBeVisible()
  await page.keyboard.press('Control+0')
  await expect.poll(width).toBeCloseTo(fitted, 0)
  await button(page, 'Zoom in').click()
  await expect.poll(width).toBeGreaterThan(fitted)
})

test('reaches the projects, the look and the shortcuts from the main menu', async ({ page }) => {
  await openSample(page)
  await button(page, 'Main menu').click()
  for (const name of ['Open project', 'Save project', 'Import look', 'Copy settings', 'Paste settings', 'Reset everything', 'Keyboard shortcuts']) {
    await expect(page.getByRole('menuitem', { name })).toBeVisible()
  }
  await page.getByRole('menuitem', { name: 'Keyboard shortcuts' }).click()
  await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toContainText('Zoom in')
})

test('shuffles the chosen look as one undo step', async ({ page }) => {
  await openSample(page)
  const before = await pixels(page)
  await button(page, 'Shuffle').click()
  await redrawn(page, before)
  await expect(card(page, 'Classic ASCII')).toBeChecked()
  await undo(page).click()
  await expect.poll(() => pixels(page)).toBe(before)
  await expect(undo(page)).toBeDisabled()
})

test('saves a look, keeps, renames and deletes it', async ({ page }) => {
  await openSample(page)
  await saveLook(page, 'Evening')
  await expect(page.getByText('Look saved', { exact: true })).toBeVisible()
  await expect(lookName(page)).toHaveText('Evening')
  await tab(page, 'Saved')
  await expect(card(page, 'Evening')).toBeChecked()

  await page.reload()
  await tab(page, 'Saved')
  await card(page, 'Evening').click()
  await expect(artwork(page)).toBeVisible()
  await button(page, 'Rename Evening').click()
  await page.getByRole('textbox', { name: 'Name' }).fill('Night')
  await button(page, 'Save').click()
  await expect(lookName(page)).toHaveText('Night')
  await button(page, 'Delete Night').click()
  await expect(card(page, 'Night')).toHaveCount(0)
  await page.locator('[data-sonner-toast]').getByRole('button', { name: 'Undo' }).click()
  await expect(card(page, 'Night')).toBeVisible()
})

test('keeps looks saved before among the saved ones', async ({ page }) => {
  await page.addInitScript(() => {
    const recipe = { version: 1, style: { id: 'braille' } }
    localStorage.setItem('portraitator-presets', JSON.stringify([{ id: 'old', name: 'From before', recipe }]))
  })
  await openSample(page)
  await tab(page, 'Saved')
  await card(page, 'From before').click()
  await expect(lookName(page)).toHaveText('From before')
})

test('stars a look and narrows the list by category and search', async ({ page }) => {
  await openSample(page)
  await tab(page, 'Favorites')
  await expect(page.getByText('Star a look to find it here.')).toBeVisible()
  await tab(page, 'Explore')
  await card(page, 'Risograph').hover()
  await button(page, 'Favorite Risograph').click()
  await page.reload()
  await tab(page, 'Favorites')
  await expect(looks(page)).toHaveCount(1)
  await expect(card(page, 'Risograph')).toBeVisible()

  // With the cutout off, the two looks drawn behind the person are left out.
  await tab(page, 'Explore')
  await button(page, 'Shapes').click()
  await expect(looks(page)).toHaveCount(5)
  const search = page.getByRole('searchbox', { name: 'Search looks' })
  await search.fill('stain')
  await expect(looks(page)).toHaveCount(1)
  await search.fill('nothing like it')
  await expect(page.getByText('No looks found.')).toBeVisible()
  await button(page, 'Clear search').first().click()
  await expect(looks(page)).toHaveCount(5)
})

test('shows no tooltip that repeats a printed name, and closes one when the list scrolls', async ({ page }) => {
  await openSample(page)
  const tooltip = page.locator('[data-slot=tooltip-content]')
  await card(page, 'Classic ASCII').hover()
  // Longer than a tooltip waits before it opens.
  await page.waitForTimeout(1000)
  await expect(tooltip).toHaveCount(0)
  await page.getByRole('button', { name: 'Switch to light theme' }).hover()
  await expect(tooltip).toBeVisible()
  await card(page, 'Risograph').evaluate((element) => element.scrollIntoView())
  await expect(tooltip).toHaveCount(0)
})

test('slides the looks by transform and opacity alone', async ({ page }) => {
  await openSample(page)
  // Read in the same turn as the click, before a slow machine is done with the slide.
  const animated = await button(page, 'Hide looks').evaluate((hide: HTMLElement) => {
    hide.click()
    return document.getAnimations().flatMap((each) => (each.effect as KeyframeEffect).getKeyframes().flatMap(Object.keys))
  })
  // Colors and visibility change without a new layout.
  const other = ['offset', 'computedOffset', 'easing', 'composite', 'transformOrigin', 'visibility']
  const moving = [...new Set(animated)].filter((key) => !other.includes(key) && !/color$/i.test(key))
  expect(moving.sort()).toEqual(['opacity', 'transform'])
})

test('collapses the looks to give the stage its width, and remembers that', async ({ page }) => {
  await openSample(page)
  const width = async () => (await page.getByRole('main').boundingBox())!.width
  const before = await width()
  await button(page, 'Hide looks').click()
  await expect.poll(width).toBeGreaterThan(before)
  await expect(button(page, 'Show looks')).toBeFocused()
  await expect(page.getByRole('radiogroup', { name: 'Looks' })).toBeHidden()
  await button(page, 'Show looks').click()
  await expect(button(page, 'Hide looks')).toBeFocused()
  await expect.poll(width).toBe(before)
  await button(page, 'Hide looks').click()
  await page.reload()
  await expect(button(page, 'Show looks')).toBeVisible()
})

test('searches and filters the looks on a phone', async ({ page }) => {
  await openSample(page)
  const search = page.getByRole('searchbox', { name: 'Search looks' })
  await search.fill('riso')
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(search).toBeVisible()
  await search.fill('')
  await expect.poll(() => looks(page).count()).toBeGreaterThan(5)
  await tab(page, 'Favorites')
  await expect(page.getByText('Star a look to find it here.')).toBeVisible()
  await expect(button(page, 'Which looks: Favorites')).toBeVisible()
})

for (const width of [1512, 900, 390]) {
  test(`keeps the category chips on one line at ${width}px, and reaches the last by keyboard`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 })
    await openSample(page)
    const panel = (await page.getByRole('navigation').boundingBox())!
    const card = (await looks(page).first().boundingBox())!
    // The panel is as tall as what it shows, and nothing of it lies over its neighbours.
    expect(card.y).toBeGreaterThanOrEqual(panel.y)
    expect(card.y + card.height).toBeLessThanOrEqual(panel.y + panel.height + 1)
    const chips = page.getByRole('group', { name: 'Categories' }).getByRole('button')
    const tops = await chips.evaluateAll((all) => all.map((chip) => chip.getBoundingClientRect().top))
    expect(new Set(tops).size).toBe(1)
    await chips.first().focus()
    for (let i = 1; i < (await chips.count()); i++) await page.keyboard.press('ArrowRight')
    await expect(chips.last()).toBeFocused()
    await expect(chips.last()).toBeInViewport({ ratio: 1 })
    expect(await overflow(page)).toBeLessThanOrEqual(0)
  })
}

for (const size of [
  { width: 1512, height: 797 },
  { width: 900, height: 800 },
  { width: 390, height: 844 },
  { width: 844, height: 390 },
]) {
  test(`keeps the bar in place when the crop opens, at ${size.width} by ${size.height}`, async ({ page }) => {
    await page.setViewportSize(size)
    await openSample(page)
    const bar = page.getByTestId('bar')
    const before = (await bar.boundingBox())!
    await button(page, 'Crop').click()
    const during = (await bar.boundingBox())!
    // Within half a pixel, which is what the two bars' layouts may round apart.
    expect(during.y).toBeCloseTo(before.y, 0)
    expect(during.height).toBeCloseTo(before.height, 0)
    expect(during.x + during.width / 2).toBeCloseTo(before.x + before.width / 2, 0)
    await page.keyboard.press('Escape')
    await expect(button(page, 'Done')).toBeHidden()
  })
}

test('sets the crop from its bar and the panel alike, free or locked, as one step', async ({ page }) => {
  await openSample(page)
  await button(page, 'Crop').click()
  const bar = page.getByTestId('bar')
  const ratio = (name: string) => bar.getByRole('button', { name, exact: true })
  const panel = page.getByRole('combobox', { name: 'Aspect ratio' })
  await expect(ratio('Free')).toHaveAttribute('aria-pressed', 'true')
  await expect(panel).toBeInViewport()
  await expect(button(page, 'Resize from the right')).toBeVisible()

  await ratio('Portrait, 4:5').click()
  await expect(panel).toContainText('Portrait, 4:5')
  await expect(button(page, 'Resize from the right')).toBeHidden()
  await button(page, 'Swap portrait and landscape').click()
  await expect(ratio('Landscape, 5:4')).toHaveAttribute('aria-pressed', 'true')

  await panel.click()
  await page.getByRole('option', { name: 'Square, 1:1' }).click()
  await expect(ratio('Square, 1:1')).toHaveAttribute('aria-pressed', 'true')
  await button(page, 'Done').click()
  await expect(button(page, 'Undo')).toBeEnabled()
  await button(page, 'Undo').click()
  await expect(button(page, 'Undo')).toBeDisabled()
})

for (const size of [
  { width: 1512, height: 797 },
  { width: 390, height: 844 },
]) {
  test(`picks a color beside its row, inside the window, at ${size.width}px, as one step`, async ({ page }) => {
    await page.setViewportSize(size)
    await openSample(page)
    await section(page, 'Colors')
    const field = page.getByRole('button', { name: /^Background: / })
    await field.click()
    const picker = page.getByRole('dialog', { name: 'Background' })
    const [at, row] = [(await picker.boundingBox())!, (await field.boundingBox())!]
    expect(at.x).toBeGreaterThanOrEqual(0)
    expect(at.y).toBeGreaterThanOrEqual(0)
    expect(at.x + at.width).toBeLessThanOrEqual(size.width)
    expect(at.y + at.height).toBeLessThanOrEqual(size.height)
    expect(at.x + at.width <= row.x || at.x >= row.x + row.width || at.y + at.height <= row.y || at.y >= row.y + row.height).toBe(true)

    const surface = picker.getByRole('slider', { name: 'Saturation and brightness' })
    const area = (await surface.boundingBox())!
    await page.mouse.move(area.x + 10, area.y + 10)
    await page.mouse.down()
    await page.mouse.move(area.x + area.width - 10, area.y + 40, { steps: 8 })
    await page.mouse.up()
    await page.keyboard.press('Escape')
    await button(page, 'Undo').click()
    await expect(button(page, 'Undo')).toBeDisabled()
  })
}

test('changes the style and keeps the name of the look', async ({ page }) => {
  await openSample(page)
  const first = await pixels(page)
  await choose(page, 'Style', 'Braille dots')
  await redrawn(page, first)
  await expect(lookName(page)).toHaveText('Classic ASCII')
  await card(page, 'Classic ASCII').click()
  await expect.poll(() => pixels(page)).toBe(first)
})

test('puts a palette on the look and takes it off again', async ({ page }) => {
  await openSample(page)
  await section(page, 'Colors')
  const first = await pixels(page)
  await card(page, 'Teal').click()
  await redrawn(page, first)
  await card(page, 'Look colors').click()
  await expect.poll(() => pixels(page)).toBe(first)
})

test('weakens the effects with one drag of Effect strength', async ({ page }) => {
  await openSample(page)
  await section(page, 'Effects')
  const first = await pixels(page)
  const strength = page.getByRole('textbox', { name: 'Effect strength value' })
  await expect(strength).toHaveValue('100')
  await strength.fill('0')
  await strength.press('Enter')
  await redrawn(page, first)
  await undo(page).click()
  await expect(strength).toHaveValue('100')
  await expect.poll(() => pixels(page)).toBe(first)

  await card(page, 'Braille on white').click()
  await expect(strength).toHaveCount(0)
})

test('offers a background behind the person of a transparent photo', async ({ page }) => {
  await openSample(page)
  await background(page)
  const mode = page.getByRole('combobox', { name: 'Mode', exact: true })
  await expect(mode).toBeDisabled()
  await expect(page.getByText('Cut out the person first.')).toBeVisible()
  const url = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 320
    canvas.getContext('2d')!.fillRect(80, 80, 160, 240)
    return canvas.toDataURL()
  })
  await page.getByLabel('Photo file').setInputFiles({ name: 'cut.png', mimeType: 'image/png', buffer: Buffer.from(url.split(',')[1]!, 'base64') })
  await expect(stage(page, 'cut.png')).toBeVisible()
  await chooseMode(page, 'Transparent')
  await expect(mode).toContainText('Transparent')
})

test('says when a file cannot be opened', async ({ page }) => {
  await page.goto('/')
  await page.getByLabel('Photo file').setInputFiles({ name: 'notes.png', mimeType: 'image/png', buffer: Buffer.from('not a picture') })
  await expect(page.getByText('This file could not be opened. Choose a PNG, JPEG or WebP.').first()).toBeVisible()
})

test('disables face detail for a photo without a face', async ({ page }) => {
  await page.goto('/')
  const url = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 320
    const context = canvas.getContext('2d')!
    context.fillStyle = context.createLinearGradient(0, 0, 320, 320)
    context.fillStyle.addColorStop(0, '#000')
    context.fillStyle.addColorStop(1, '#fff')
    context.fillRect(0, 0, 320, 320)
    return canvas.toDataURL()
  })
  await page.getByLabel('Photo file').setInputFiles({ name: 'ramp.png', mimeType: 'image/png', buffer: Buffer.from(url.split(',')[1]!, 'base64') })
  await section(page, 'Photo')
  await expect(page.getByText('No face found')).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Face detail value' })).toBeDisabled()
})

test('looks for faces again once a photo that was stored upside down is turned upright', async ({ page }) => {
  await openSample(page)
  const file = await readFile(portrait)
  const stored = await page.evaluate(async (base64) => {
    const image = await createImageBitmap(await (await fetch(`data:image/jpeg;base64,${base64}`)).blob())
    const canvas = document.createElement('canvas')
    canvas.width = image.width
    canvas.height = image.height
    const context = canvas.getContext('2d')!
    context.rotate(Math.PI)
    context.drawImage(image, -image.width, -image.height)
    return canvas.toDataURL('image/jpeg', 0.92).split(',')[1]!
  }, file.toString('base64'))
  await page.getByLabel('Photo file').setInputFiles({ name: 'scan.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(stored, 'base64') })
  await section(page, 'Crop')
  await expect(page.getByText('No face found')).toBeVisible()
  await button(page, 'Rotate right').click()
  await button(page, 'Rotate right').click()
  await expect(button(page, 'Fit to face')).toBeEnabled()
  await expect(page.getByText('No face found')).toBeHidden()
})

test('keeps Fit to face usable with the face it has while a turned photo is looked at again', async ({ page }) => {
  await openSample(page)
  await section(page, 'Crop')
  const fit = button(page, 'Fit to face')
  await expect(fit).toBeEnabled()
  // Every time the button is turned off from here on, however shortly.
  await fit.evaluate((found) => {
    const record = { off: 0 }
    Object.assign(window, { record })
    new MutationObserver(() => {
      if ((found as HTMLButtonElement).disabled) record.off++
    }).observe(found, { attributes: true })
  })
  await button(page, 'Rotate right').click()
  await expect(artwork(page)).toHaveAttribute('aria-busy', 'false')
  await page.waitForTimeout(1500)
  expect(await page.evaluate(() => (window as unknown as { record: { off: number } }).record.off)).toBe(0)
  await expect(fit).toBeEnabled()
})

test('says when the browser cannot draw the preview', async ({ page }) => {
  await page.addInitScript(() => {
    const original = OffscreenCanvas.prototype.getContext
    OffscreenCanvas.prototype.getContext = function (this: OffscreenCanvas, type: string, ...rest: unknown[]) {
      return type === 'webgl2' ? null : original.call(this, type as '2d', ...(rest as []))
    } as typeof original
  })
  await page.goto('/')
  await expect(page.getByText("This browser can't draw the preview.")).toBeVisible()
})

/** Puts `script` in front of the worker that draws, which scripts of the page do not reach. */
const inDrawingWorker = (page: Page, script: string) =>
  page.route(/render\.worker/, async (route) => {
    const response = await route.fetch()
    await route.fulfill({ response, body: `${script}\n${await response.text()}` })
  })

const keepContexts = `
  self.contexts = []
  const original = OffscreenCanvas.prototype.getContext
  OffscreenCanvas.prototype.getContext = function (type, ...rest) {
    const context = original.call(this, type, ...rest)
    if (type === 'webgl2' && context) self.contexts.push(context)
    return context
  }`

test('draws in the page where a worker cannot have WebGL2', async ({ page }) => {
  await inDrawingWorker(page, "OffscreenCanvas.prototype.getContext = ((original) => function (type, ...rest) { return type === 'webgl2' ? null : original.call(this, type, ...rest) })(OffscreenCanvas.prototype.getContext)")
  await openSample(page)
  const before = await pixels(page)
  await detail(page).fill('60')
  await detail(page).press('Enter')
  await redrawn(page, before)
  await expect(page.locator('[data-thumbnail="look:a-classic"]')).toBeAttached()
})

test('draws again after a lost context, and offers a reload after a second loss', async ({ page }) => {
  await inDrawingWorker(page, keepContexts)
  const lose = () =>
    page.workers().find((worker) => worker.url().includes('render.worker'))!.evaluate(() => {
      const { contexts } = self as unknown as { contexts: WebGL2RenderingContext[] }
      for (const gl of contexts) if (!gl.isContextLost()) gl.getExtension('WEBGL_lose_context')!.loseContext()
    })
  const draws = async (value: string) => {
    const before = await pixels(page)
    await detail(page).fill(value)
    await detail(page).press('Enter')
    await redrawn(page, before)
  }

  await openSample(page)
  await lose()
  await draws('60')
  await expect(page.getByRole('button', { name: 'Reload preview' })).toHaveCount(0)

  await lose()
  await page.getByRole('button', { name: 'Reload preview' }).click()
  await expect(page.getByRole('button', { name: 'Reload preview' })).toHaveCount(0)
  await draws('120')
})

test('starts dark, keeps a chosen theme without a flash and leaves the artwork alone', async ({ page }) => {
  // The theme of the page at every change from the moment there is a body to paint.
  await page.addInitScript(() => {
    const seen: boolean[] = []
    Object.assign(window, { seen })
    new MutationObserver(() => {
      if (document.body) seen.push(document.documentElement.classList.contains('dark'))
    }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] })
  })
  const themes = () => page.evaluate(() => [...new Set((window as unknown as { seen: boolean[] }).seen)])
  const surface = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor)

  await openSample(page)
  expect(await themes()).toEqual([true])
  expect(await surface()).toBe('rgb(10, 10, 11)')
  const dark = await pixels(page)
  const thumbnail = page.locator('[data-thumbnail="look:a-classic"]')
  const drawn = () => thumbnail.evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL())
  await expect(thumbnail).toBeVisible()
  const small = await drawn()

  await toggleTheme(page)
  expect(await surface()).toBe('rgb(255, 255, 255)')
  expect(await pixels(page)).toBe(dark)
  expect(await drawn()).toBe(small)

  await page.reload()
  await expect(artwork(page)).toBeVisible()
  expect(await themes()).toEqual([false])
})

/** Where the looks, the stage and the settings are. */
async function regions(page: Page) {
  const box = async (role: 'navigation' | 'main' | 'complementary') => (await page.getByRole(role).boundingBox())!
  return [await box('navigation'), await box('main'), await box('complementary')] as const
}

const overflow = (page: Page) =>
  page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - window.innerWidth)

async function dockFits(page: Page) {
  const main = (await page.getByRole('main').boundingBox())!
  for (const name of ['Open photo', 'Samples', 'Shuffle', 'Export']) {
    const box = (await page.getByRole('main').getByRole('button', { name, exact: true }).boundingBox())!
    expect(box.x, name).toBeGreaterThanOrEqual(main.x)
    expect(box.x + box.width, name).toBeLessThanOrEqual(main.x + main.width)
  }
}

for (const size of [
  { width: 1440, height: 900, gallery: 305, inspector: 336 },
  { width: 900, height: 800, gallery: 233, inspector: 296 },
]) {
  test(`puts looks, stage and settings side by side at ${size.width}px`, async ({ page }) => {
    await page.setViewportSize(size)
    await openSample(page)
    const [list, canvas, settings] = await regions(page)
    expect(list.width).toBe(size.gallery)
    expect(settings.width).toBe(size.inspector)
    expect(list.x + list.width).toBeLessThanOrEqual(canvas.x)
    expect(canvas.x + canvas.width).toBeLessThanOrEqual(settings.x)
    expect(await overflow(page)).toBeLessThanOrEqual(0)
    await dockFits(page)
  })
}

test('stacks stage, looks and settings on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await openSample(page)
  const [list, canvas, settings] = await regions(page)
  expect(canvas.height).toBeGreaterThanOrEqual(844 * 0.45 - 1)
  expect(canvas.y + canvas.height).toBeLessThanOrEqual(list.y)
  expect(list.y + list.height).toBeLessThanOrEqual(settings.y + 1)
  expect(await overflow(page)).toBeLessThanOrEqual(0)
  await dockFits(page)
  for (const name of ['Undo', 'Redo']) await expect(button(page, name)).toBeInViewport()
})

for (const width of [320, 360, 390]) {
  test.describe(`${width} pixels wide, by touch`, () => {
    test.use({ viewport: { width, height: 700 }, hasTouch: true, isMobile: true })

    test('keeps every button of the top bar whole and finger sized', async ({ page }) => {
      await openSample(page)
      await expect(button(page, 'Export')).toBeInViewport({ ratio: 1 })
      const buttons = await page.getByRole('banner').getByRole('button').all()
      for (const each of [...buttons.slice(-5), button(page, 'Main menu')]) {
        if (!(await each.isVisible())) continue
        await expect(each).toBeInViewport({ ratio: 1 })
        expect((await each.boundingBox())!.width).toBeGreaterThanOrEqual(44)
      }
      await button(page, 'Main menu').click()
      await expect(page.getByRole('menuitem', { name: 'Share' })).toBeVisible()
      await expect(page.getByRole('menuitem', { name: /^Switch to/ })).toBeVisible()
    })
  })
}

for (const size of [
  { width: 844, height: 390 },
  { width: 568, height: 320 },
]) {
  test(`opens the looks over the stage at ${size.width} by ${size.height}`, async ({ page }) => {
    await page.setViewportSize(size)
    await openSample(page)
    await expect(page.getByRole('navigation')).toBeHidden()
    const canvas = (await page.getByRole('main').boundingBox())!
    const settings = (await page.getByRole('complementary').boundingBox())!
    expect(canvas.x + canvas.width).toBeLessThanOrEqual(settings.x)
    await expect(detail(page)).toBeInViewport({ ratio: 1 })
    expect(await overflow(page)).toBeLessThanOrEqual(0)
    const action = (await button(page, 'Export').boundingBox())!
    expect(action.x + action.width).toBeLessThanOrEqual(canvas.x + canvas.width)
    await button(page, 'Export').click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toBeHidden()

    await button(page, 'Looks').click()
    await expect(page.getByRole('navigation')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('navigation')).toBeHidden()
    await expect(button(page, 'Looks')).toBeFocused()
    await button(page, 'Looks').click()
    await card(page, 'Green terminal').click()
    await expect(page.getByRole('navigation')).toBeHidden()
    await expect(lookName(page)).toHaveText('Green terminal')
  })

  test(`browses the looks with the arrow keys without closing them at ${size.width} by ${size.height}`, async ({ page }) => {
    await page.setViewportSize(size)
    await openSample(page)
    for (const key of ['Enter', 'Space']) {
      await button(page, 'Looks').click()
      await page.getByRole('navigation').getByRole('radio', { checked: true }).focus()
      const before = await lookName(page).textContent()
      await page.keyboard.press('ArrowRight')
      await expect(lookName(page)).not.toHaveText(before!)
      await expect(page.getByRole('navigation')).toBeVisible()
      await page.keyboard.press(key)
      await expect(page.getByRole('navigation')).toBeHidden()
      await expect(button(page, 'Looks')).toBeFocused()
    }
    await button(page, 'Looks').click()
    await page.getByRole('navigation').getByRole('radio', { checked: true }).click()
    await expect(page.getByRole('navigation')).toBeHidden()
  })
}

test('draws no artwork while the crop is set, and one when it is done', async ({ page }) => {
  await openSample(page)
  await page.waitForTimeout(1000)
  const renders = () => page.evaluate(() => (window as Window & { renders?: number }).renders)
  await page.evaluate(() => {
    const counted = Object.assign(window as Window & { renders?: number }, { renders: 0 })
    for (const way of ['putImageData', 'drawImage'] as const) {
      const show = CanvasRenderingContext2D.prototype[way] as (...args: unknown[]) => void
      CanvasRenderingContext2D.prototype[way] = function (this: CanvasRenderingContext2D, ...args: unknown[]) {
        if (this.canvas.dataset.testid === 'artwork') counted.renders!++
        show.apply(this, args)
      }
    }
  })
  await page.getByRole('toolbar', { name: 'Tools' }).getByRole('button', { name: 'Crop' }).click()
  const at = (await button(page, 'Resize from the bottom right').boundingBox())!
  await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2)
  await page.mouse.down()
  await page.mouse.move(at.x - 200, at.y - 60, { steps: 6 })
  await page.mouse.up()
  await page.waitForTimeout(1000)
  expect(await renders()).toBe(0)
  await button(page, 'Done').click()
  await expect.poll(renders).toBe(1)
  await page.waitForTimeout(1000)
  expect(await renders()).toBe(1)
})

for (const [width, orientation, key] of [
  [1512, 'vertical', 'ArrowDown'],
  [390, 'horizontal', 'ArrowRight'],
] as const) {
  test(`moves through the settings tabs the way they are laid out at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 })
    await openSample(page)
    const tabs = page.getByRole('complementary').getByRole('tablist')
    // A tab list that says nothing is a horizontal one.
    await expect.poll(async () => (await tabs.getAttribute('aria-orientation')) ?? 'horizontal').toBe(orientation)
    await tabs.getByRole('tab', { name: /^Style/ }).focus()
    await page.keyboard.press(key)
    await expect(tabs.getByRole('tab', { name: /^Layers/ })).toBeFocused()
  })
}

test('has no serious accessibility problem in either theme', async ({ page }) => {
  // Colors caught halfway through a change of theme have the contrast of neither.
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const check = async (screen: string) => {
    for (const theme of ['first', 'other']) {
      expect(await seriousProblems(page), `${screen}, ${theme} theme`).toEqual([])
      if (await page.getByRole('dialog').count()) {
        await page.evaluate(() => document.documentElement.classList.toggle('dark'))
      } else {
        await toggleTheme(page)
      }
    }
  }
  await page.goto('/')
  await expect(artwork(page)).toBeVisible()
  await check('first screen')

  await button(page, 'Close').click()
  for (const name of ['Style', 'Layers', 'Colors', 'Effects', 'Photo', 'Cutout', 'Crop']) {
    await section(page, name)
    await check(`${name} settings`)
  }
  await section(page, 'Effects')
  await page.getByRole('switch', { name: 'Grain' }).click()

  await saveLook(page, 'Mine')
  await tab(page, 'Saved')
  await expect(card(page, 'Mine')).toBeVisible()
  await check('saved looks')

  await button(page, 'Save look').click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await check('save dialog')
})

test('styles menus, dialogs, tooltips and toasts under the headers the Go app sends', async ({ page }) => {
  await page.route(
    (url) => url.pathname === '/',
    async (route) => {
      const response = await route.fetch()
      await route.fulfill({ response, headers: { ...response.headers(), 'content-security-policy': "frame-ancestors 'none'" } })
    },
  )
  const errors: string[] = []
  // Answering the page from here keeps the development server's reload socket from connecting.
  page.on('console', (message) => {
    if (message.type() === 'error' && !/WebSocket|\[vite\]/.test(message.text())) errors.push(message.text())
  })
  page.on('pageerror', (error) => errors.push(error.message))
  const background = (selector: string) =>
    page.locator(selector).evaluate((element) => getComputedStyle(element).backgroundColor)

  await openSample(page)
  await page.getByRole('button', { name: 'Switch to light theme' }).hover()
  await expect(page.locator('[data-slot=tooltip-content]')).toBeVisible()
  await page.getByRole('combobox', { name: 'Character set' }).click()
  await expect(page.getByRole('option', { name: 'Detailed' })).toBeVisible()
  expect(await background('[data-slot=select-content]')).toBe('rgb(17, 17, 19)')
  await page.getByRole('option', { name: 'Detailed' }).click()
  await button(page, 'Save look').click()
  expect(await background('[data-slot=dialog-content]')).toBe('rgb(17, 17, 19)')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.locator('[data-sonner-toast]')).toBeVisible()
  expect(await background('[data-sonner-toast]')).toBe('rgb(17, 17, 19)')
  expect(errors).toEqual([])
})

const corrupt = { name: 'notes.png', mimeType: 'image/png', buffer: Buffer.from('not a picture') }
const open = (page: Page, file: string | typeof corrupt) => page.getByLabel('Photo file').setInputFiles(file)

test('goes on looking for faces when the next file cannot be opened', async ({ page }) => {
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  await page.route(
    (url) => url.pathname.includes('blaze-face') && !url.searchParams.has('url'),
    async (route) => {
      await held
      await route.continue()
    },
  )
  await page.goto('/')
  await open(page, portrait)
  await expect(artwork(page)).toBeVisible()
  await section(page, 'Photo')
  await expect(page.getByText('Looking for a face…')).toBeVisible()
  await open(page, corrupt)
  await expect(page.getByText('This file could not be opened.').first()).toBeVisible()
  release()
  await expect(page.getByRole('textbox', { name: 'Face detail value' })).toBeEnabled()
})

test('shows a failed stage for a photo whose style settings cannot be drawn', async ({ page }) => {
  await openSample(page)
  const characters = page.getByRole('textbox', { name: 'Custom characters, light to dense' })
  await characters.fill('漢')
  await characters.press('Enter')
  await expect(page.getByText(/font has no character/)).toBeVisible()
  await open(page, portrait)
  await expect(page.getByRole('alert').filter({ hasText: 'The preview could not be drawn.' })).toBeVisible()
  await expect(page.getByTestId('status')).toHaveCount(0)
  await expect(page.getByText(/font has no character/)).toBeVisible()
  await characters.fill('')
  await characters.press('Enter')
  await expect(artwork(page)).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('replaces a failed rendering with why the next one was refused', async ({ page }) => {
  // One graphics error, at the first rendering.
  await inDrawingWorker(
    page,
    `
    const original = WebGL2RenderingContext.prototype.getError
    let failed = false
    WebGL2RenderingContext.prototype.getError = function () {
      if (failed) return original.call(this)
      failed = true
      return this.INVALID_OPERATION
    }`,
  )
  // Without its faces arriving, nothing but a change of settings draws the photo again.
  await page.route(
    (url) => url.pathname.includes('blaze-face') && !url.searchParams.has('url'),
    () => {},
  )
  await page.goto('/')
  await open(page, portrait)
  const again = page.getByRole('button', { name: 'Try again' })
  await expect(again).toBeVisible()
  const characters = page.getByRole('textbox', { name: 'Custom characters, light to dense' })
  await characters.fill('漢')
  await characters.press('Enter')
  await expect(page.getByText('Check the style settings.')).toBeVisible()
  await expect(again).toHaveCount(0)
  await characters.fill('')
  await characters.press('Enter')
  await expect(artwork(page)).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('says that the browser cannot draw where there is no canvas off the page', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(window, 'OffscreenCanvas', { value: undefined }))
  await page.goto('/')
  await expect(page.getByText("This browser can't draw the preview.")).toBeVisible()
})

test('keeps the save dialog open when the browser keeps nothing', async ({ page }) => {
  await page.addInitScript(() => {
    const original = Storage.prototype.setItem
    Storage.prototype.setItem = function (this: Storage, key: string, value: string) {
      if (key === 'portraitator-presets') throw new DOMException('full', 'QuotaExceededError')
      original.call(this, key, value)
    }
  })
  await openSample(page)
  await saveLook(page, 'Mine')
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('could not keep the look')
  await expect(page.getByText('Look saved', { exact: true })).toHaveCount(0)
})

test('refuses a color that is none', async ({ page }) => {
  await openSample(page)
  await section(page, 'Colors')
  await page.getByRole('button', { name: /^Background:/ }).click()
  const hex = page.getByRole('textbox', { name: 'Background hex value' })
  await hex.fill('purple-ish')
  await hex.press('Enter')
  await expect(page.getByText('Enter a color such as #2C0842')).toBeVisible()
})

test('tries a failed rendering again', async ({ page }) => {
  await inDrawingWorker(
    page,
    `
    const original = WebGL2RenderingContext.prototype.getError
    WebGL2RenderingContext.prototype.getError = function () {
      return self.broken ? this.INVALID_OPERATION : original.call(this)
    }`,
  )
  const broken = (value: boolean) =>
    page.workers().find((worker) => worker.url().includes('render.worker'))!.evaluate((value) => Object.assign(self, { broken: value }), value)
  await openSample(page)
  const before = await pixels(page)
  await broken(true)
  // Errors of a drawing already made are asked for at most once a second.
  await page.waitForTimeout(1100)
  await detail(page).fill('60')
  await detail(page).press('Enter')
  const again = page.getByRole('button', { name: 'Try again' })
  await expect(again).toBeVisible()
  expect(await pixels(page)).toBe(before)
  await broken(false)
  await again.click()
  await redrawn(page, before)
  await expect(again).toHaveCount(0)
})

test('says when a large photo was scaled down', async ({ page }) => {
  await page.goto('/')
  const url = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 8300
    canvas.height = 830
    canvas.getContext('2d')!.fillRect(0, 0, 4000, 830)
    return canvas.toDataURL()
  })
  await open(page, { name: 'wide.png', mimeType: 'image/png', buffer: Buffer.from(url.split(',')[1]!, 'base64') })
  await expect(page.getByText('Large photo scaled to 8192 × 819 pixels.')).toBeVisible()
})

test('shows where a dragged file would drop', async ({ page }) => {
  await openSample(page)
  const drag = (type: 'dragenter' | 'dragleave') =>
    page.evaluate((type) => {
      const data = new DataTransfer()
      data.items.add(new File([''], 'photo.png', { type: 'image/png' }))
      document.querySelector('main')!.dispatchEvent(new DragEvent(type, { dataTransfer: data, bubbles: true }))
    }, type)
  await drag('dragenter')
  await expect(page.getByText('Drop to open')).toBeVisible()
  await drag('dragleave')
  await expect(page.getByText('Drop to open')).toHaveCount(0)
})

test('keeps a slider drag as one step, with the number following the thumb', async ({ page }) => {
  await openSample(page)
  const value = page.getByRole('textbox', { name: 'Detail value' })
  const start = await value.inputValue()
  const track = (await page.locator('[data-slot="slider-track"]').first().boundingBox())!
  const y = track.y + track.height / 2
  await page.mouse.move(track.x + track.width * 0.3, y)
  await page.mouse.down()
  await page.mouse.move(track.x + track.width * 0.9, y, { steps: 10 })
  const dragged = await value.inputValue()
  await page.mouse.up()
  expect(dragged).not.toBe(start)
  await expect(value).toHaveValue(dragged)
  await undo(page).click()
  await expect(value).toHaveValue(start)
  await expect(undo(page)).toBeDisabled()
})

/** Clicks and reads what moves in the same turn, before any of it is over: the animated properties. */
const moved = (control: Locator) =>
  control.evaluate((element: HTMLElement) => {
    element.click()
    const timing = ['offset', 'computedOffset', 'easing', 'composite']
    const animated = document.getAnimations().flatMap((each) => (each.effect as KeyframeEffect).getKeyframes().flatMap(Object.keys))
    return [...new Set(animated)].filter((property) => !timing.includes(property)).sort()
  })

test('slides a switch and opens what it reveals by transform, opacity and color alone', async ({ page }) => {
  await openSample(page)
  await page.getByRole('tab', { name: /^Effects/ }).click()
  const effect = page.getByRole('switch', { name: 'Duotone' })
  const row = page.getByRole('listitem').filter({ has: effect })
  const composited = ['backgroundColor', 'color', 'opacity', 'scale', 'transform', 'transformOrigin', 'translate', 'borderColor']

  for (let time = 0; time < 2; time++) {
    // From rest: nothing moves of what came before.
    await expect.poll(() => page.evaluate(() => document.getAnimations().length)).toBe(0)
    const properties = await moved(effect)
    expect(properties).toEqual(expect.arrayContaining(['translate', 'transform', 'opacity']))
    expect(properties.filter((each) => !composited.includes(each) && !each.endsWith('Color'))).toEqual([])
  }
  // Closed again, what was revealed is gone once it has faded.
  await expect(row.getByRole('slider')).toHaveCount(0)

  await expect.poll(() => page.evaluate(() => document.getAnimations().length)).toBe(0)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  expect(await moved(effect)).toEqual([])
  await expect(row.getByRole('slider').first()).toBeVisible()
  expect(await moved(effect)).toEqual([])
  await expect(row.getByRole('slider')).toHaveCount(0)
})

test('opens the looks in crop mode without cutting the picture at the edge of the stage', async ({ page }) => {
  await openSample(page)
  await page.getByRole('button', { name: 'Hide looks' }).click()
  await page.getByRole('toolbar', { name: 'Tools' }).getByRole('button', { name: 'Crop' }).click()
  const crop = page.getByTestId('crop')
  const clips = () => crop.evaluate((element) => getComputedStyle(element).overflowX)
  await expect.poll(() => page.evaluate(() => document.getAnimations().length)).toBe(0)
  await expect(page.getByTestId('picture')).toBeHidden()
  // Read in the turn of the click, while the picture is still where the wider stage had it.
  const during = await page.getByRole('button', { name: 'Show looks' }).evaluate((button: HTMLElement) => {
    button.click()
    const stage = document.querySelector('[data-testid="crop"]')!
    return { overflow: getComputedStyle(stage).overflowX, moving: document.getAnimations().length }
  })
  expect(during.moving).toBeGreaterThan(0)
  expect(during.overflow).toBe('visible')
  await expect.poll(clips).toBe('hidden')
})

interface TraceEvent {
  cat: string
  id?: string
  id2?: { local: string }
  args: { data?: { displayName?: string; compositeFailed?: number } }
}

test('leaves the looks slide to the compositor, which a busy page does not stop', async ({ page, browser }) => {
  await openSample(page)
  const still = () => expect.poll(() => page.evaluate(() => document.getAnimations().length)).toBe(0)
  await still()
  await browser.startTracing(page, { categories: ['blink.animations'] })
  await page.getByRole('button', { name: 'Hide looks' }).click()
  await still()
  const trace = JSON.parse((await browser.stopTracing()).toString()) as { traceEvents: TraceEvent[] }

  // An animation begins under a name, which is empty for one made by script, and is then reported
  // on under its number, which the next one may take over.
  const named = new Map<string, string>()
  let slides = 0
  const refused: number[] = []
  for (const { cat, id, id2, args } of trace.traceEvents) {
    if (!cat.includes('blink.animations') || !args.data) continue
    const number = id2?.local ?? id!
    const { displayName, compositeFailed } = args.data
    if (displayName !== undefined) {
      named.set(number, displayName)
      if (displayName === '') slides++
    } else if (compositeFailed && named.get(number) === '') refused.push(compositeFailed)
  }
  expect(slides).toBeGreaterThan(3)
  expect(refused).toEqual([])
})

/** Moves a slider that is held and presses undo before the next frame. */
async function undoneWithinTheFrame(page: Page) {
  const track = (await page.locator('[data-slot="slider-track"]').first().boundingBox())!
  const y = track.y + track.height / 2
  await page.mouse.move(track.x + track.width * 0.3, y)
  await page.mouse.down()
  await page.mouse.move(track.x + track.width * 0.4, y)
  await expect(undo(page)).toBeEnabled()
  await page.evaluate(
    ({ x, y }) => {
      document.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: x, clientY: y, buttons: 1, pointerId: 1 }))
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }))
    },
    { x: track.x + track.width * 0.9, y },
  )
}

test('undoes a slider drag whole, with the value that had yet to be passed on', async ({ page }) => {
  await openSample(page)
  const value = page.getByRole('textbox', { name: 'Detail value' })
  const start = await value.inputValue()
  await undoneWithinTheFrame(page)
  await expect(value).toHaveValue(start)
  await page.mouse.up()
  // Neither what waited nor the letting go puts the drag back, and redo still has it.
  await expect(value).toHaveValue(start)
  const redo = page.getByRole('button', { name: 'Redo' })
  await expect(redo).toBeEnabled()
  await redo.click()
  await expect(value).not.toHaveValue(start)
})

const setting = (page: Page, name: string) => page.getByRole('textbox', { name: `${name} value` })

/** Types a setting's number and waits for the picture it draws. */
async function enter(page: Page, name: string, value: string) {
  const before = await pixels(page)
  await setting(page, name).fill(value)
  await setting(page, name).press('Enter')
  return redrawn(page, before)
}

test('sets what lies behind the style, how the style mixes with it and how strongly it takes the photo', async ({ page }) => {
  // The background is what lies behind the person, who has to be cut out for there to be one.
  await page.addInitScript(() => localStorage.setItem('portraitator-cutout', 'on'))
  await openSample(page)
  await card(page, 'Classic ASCII').click()
  const blend = page.getByRole('combobox', { name: 'Blend mode' })
  await background(page)
  // Softness is of the blurred photo, and opacity of either photo.
  await expect(setting(page, 'Softness')).toHaveCount(0)
  await expect(setting(page, 'Background opacity')).toHaveCount(0)
  await chooseMode(page, 'Original photo')
  await expect(setting(page, 'Background opacity')).toHaveValue('100')
  await expect(setting(page, 'Softness')).toHaveCount(0)
  await choose(page, 'Mode', 'Blurred photo')
  await expect(setting(page, 'Softness')).toHaveValue('100')
  await enter(page, 'Softness', '300')
  await enter(page, 'Background opacity', '50')

  await section(page, 'Style')
  await enter(page, 'Style opacity', '60')
  let before = await pixels(page)
  await choose(page, 'Blend mode', 'Difference')
  await redrawn(page, before)
  await enter(page, 'Brightness', '40')
  await enter(page, 'Contrast', '30')
  await enter(page, 'Coverage', '70')

  await chooseMode(page, 'Transparent')
  await section(page, 'Style')
  await expect(blend).toBeDisabled()
  before = await pixels(page)
  await button(page, 'Reset style settings').click()
  await redrawn(page, before)
  await expect(setting(page, 'Style opacity')).toHaveValue('100')
  await expect(setting(page, 'Coverage')).toHaveValue('100')
  await expect(blend).toContainText('Normal')
  await expect(button(page, 'Reset style settings')).toHaveCount(0)
})

test('fills a slider that goes both ways from its zero, not from the start of the track', async ({ page }) => {
  await openSample(page)
  const control = page.locator('[data-slot="slider"]', { has: page.getByRole('slider', { name: 'Brightness' }) })
  /** Where the filled part starts and ends, as shares of the track. */
  const filled = () =>
    control.evaluate((element) => {
      const track = element.querySelector('[data-slot="slider-track"]')!.getBoundingClientRect()
      const range = element.querySelector('[data-slot="slider-range"]')!.getBoundingClientRect()
      return [range.left, range.right].map((at) => Math.round(((at - track.left) / track.width) * 100) / 100)
    })
  await expect.poll(filled).toEqual([0.5, 0.5])
  await setting(page, 'Brightness').fill('50')
  await setting(page, 'Brightness').press('Enter')
  await expect.poll(filled).toEqual([0.5, 0.75])
  await setting(page, 'Brightness').fill('-50')
  await setting(page, 'Brightness').press('Enter')
  await expect.poll(filled).toEqual([0.25, 0.5])
})

test('fills gamma and saturation from the value that changes nothing', async ({ page }) => {
  await openSample(page)
  await section(page, 'Photo')
  // As typed: a factor of 1, which Saturation shows as a percentage.
  for (const [name, neutral] of [['Gamma', 1], ['Saturation', 100]] as const) {
    const control = page.locator('[data-slot="slider"]', { has: page.getByRole('slider', { name }) })
    const filled = () => control.locator('[data-slot="slider-range"]').evaluate((range) => range.getBoundingClientRect().width)
    await setting(page, name).fill(String(neutral))
    await setting(page, name).press('Enter')
    await expect.poll(filled, name).toBe(0)
  }
  // Below it, the fill runs back from there.
  const slider = page.getByRole('slider', { name: 'Saturation' })
  await slider.focus()
  await slider.press('Home')
  const control = page.locator('[data-slot="slider"]', { has: slider })
  await expect
    .poll(() =>
      control.evaluate((element) => {
        const track = element.querySelector('[data-slot="slider-track"]')!.getBoundingClientRect()
        const range = element.querySelector('[data-slot="slider-range"]')!.getBoundingClientRect()
        return [range.left, range.right].map((at) => Math.round(((at - track.left) / track.width) * 100) / 100)
      }),
    )
    .toEqual([0, 0.5])
})

test('grades the picture by a named color filter and by its settings, among the colors', async ({ page }) => {
  await openSample(page)
  await card(page, 'Classic ASCII').click()
  await section(page, 'Colors')
  const chip = (name: string) => page.getByRole('group', { name: 'Color filter presets' }).getByRole('button', { name, exact: true })
  await expect(chip('None')).toHaveAttribute('aria-pressed', 'true')
  await expect(setting(page, 'Saturation')).toHaveValue('100')
  await expect(setting(page, 'Hue')).toHaveValue('0')
  await expect(setting(page, 'Hue').locator('..')).toContainText('°')
  const plain = await pixels(page)
  await chip('Sepia').click()
  await redrawn(page, plain)
  await expect(chip('Sepia')).toHaveAttribute('aria-pressed', 'true')
  await expect(setting(page, 'Grayscale')).toHaveValue('100')
  await enter(page, 'Tint strength', '20')
  await expect(chip('Sepia')).toHaveAttribute('aria-pressed', 'false')
  await expect(chip('None')).toHaveAttribute('aria-pressed', 'false')
  await chip('None').click()
  await expect.poll(() => pixels(page)).toBe(plain)
  await section(page, 'Effects')
  await expect(page.getByRole('switch', { name: 'Color filter' })).toHaveCount(0)
})

test('bends the tones along curves, by pointer and keyboard, a channel at a time', async ({ page }) => {
  await openSample(page)
  await card(page, 'Classic ASCII').click()
  await section(page, 'Effects')
  await page.getByRole('switch', { name: 'Curves' }).click()
  const graph = page.getByTestId('curve-graph')
  const point = (name: string) => graph.getByRole('button', { name: new RegExp(`^${name}`) })
  await expect(graph.getByRole('button')).toHaveCount(2)
  // The histogram of the picture, which the worker counts.
  await expect(page.getByTestId('histogram')).toHaveAttribute('d', /L/)
  const plain = await pixels(page)

  // The graph opens low in the list, and the pointer only reaches what is in sight.
  await graph.scrollIntoViewIfNeeded()
  let box = (await graph.boundingBox())!
  const at = (x: number, y: number) => [box.x + (x / 255) * box.width, box.y + (1 - y / 255) * box.height] as const
  await page.mouse.move(...at(64, 64))
  await page.mouse.down()
  await page.mouse.move(...at(64, 160), { steps: 5 })
  await page.mouse.up()
  await redrawn(page, plain)
  await expect(graph.getByRole('button')).toHaveCount(3)
  await expect(setting(page, 'Input')).toHaveValue('64')
  await expect(setting(page, 'Output')).toHaveValue('160')

  await point('Point 2').press('ArrowUp')
  await point('Point 2').press('Shift+ArrowRight')
  await expect(setting(page, 'Input')).toHaveValue('74')
  await expect(setting(page, 'Output')).toHaveValue('161')
  await enter(page, 'Output', '200')
  await expect(point('Point 2')).toHaveAccessibleName('Point 2, input 74, output 200')

  await page.getByRole('button', { name: 'Red', exact: true }).click()
  await expect(graph.getByRole('button')).toHaveCount(2)
  await page.getByRole('button', { name: 'RGB', exact: true }).click()
  await point('Point 2').press('Delete')
  await expect(graph.getByRole('button')).toHaveCount(2)
  await expect.poll(() => pixels(page)).toBe(plain)

  // Dragged out of the graph, a point is gone. The panel has scrolled to what was typed in.
  box = (await graph.boundingBox())!
  await page.mouse.click(...at(128, 200))
  await expect(graph.getByRole('button')).toHaveCount(3)
  await page.mouse.move(...at(128, 200))
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2, box.y - 60, { steps: 5 })
  await page.mouse.up()
  await expect(graph.getByRole('button')).toHaveCount(2)

  const chip = (name: string) => page.getByRole('group', { name: 'Curve presets' }).getByRole('button', { name, exact: true })
  await chip('Negative').click()
  await redrawn(page, plain)
  await expect(chip('Negative')).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Reset RGB curve' }).click()
  await expect.poll(() => pixels(page)).toBe(plain)
  // A preset is one step back.
  await page.keyboard.press('Control+z')
  await redrawn(page, plain)
  await expect(chip('Negative')).toHaveAttribute('aria-pressed', 'true')
})

test('gives everything back at once, as one undo step', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('portraitator-cutout', 'on'))
  await openSample(page)
  const plain = await pixels(page)
  await section(page, 'Effects')
  await page.getByRole('switch', { name: 'Posterize' }).click()
  await redrawn(page, plain)
  await section(page, 'Cutout')
  const cutOut = page.getByRole('switch', { name: 'Cut out person' })
  const reset = button(page, 'Reset cutout settings')
  await expect(reset).toHaveCount(0)
  await cutOut.click()
  await reset.click()
  await expect(cutOut).toBeChecked()
  await expect(reset).toHaveCount(0)
  await cutOut.click()
  const changed = await pixels(page)
  await button(page, 'Main menu').click()
  await page.getByRole('menuitem', { name: 'Reset everything' }).click()
  await expect(cutOut).toBeChecked()
  await expect.poll(() => pixels(page)).toBe(plain)
  await undo(page).click()
  await section(page, 'Effects')
  await expect(page.getByRole('switch', { name: 'Posterize' })).toBeChecked()
  expect(changed).not.toBe(plain)
})

test('copies the settings and pastes them back, or takes them in the import dialog', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await openSample(page)
  const menu = async (name: string) => {
    await button(page, 'Main menu').click()
    await page.getByRole('menuitem', { name }).click()
  }
  const plain = await pixels(page)
  await section(page, 'Effects')
  const posterize = page.getByRole('switch', { name: 'Posterize' })
  await posterize.click()
  await redrawn(page, plain)
  await menu('Copy settings')
  await expect(page.getByText('Settings copied', { exact: true })).toBeVisible()
  await posterize.click()
  await expect.poll(() => pixels(page)).toBe(plain)
  await menu('Paste settings')
  await expect(posterize).toBeChecked()
  await page.evaluate(() => navigator.clipboard.writeText('a shopping list'))
  await menu('Paste settings')
  await expect(page.getByRole('dialog', { name: 'Import a look' })).toBeVisible()
})

test.describe('by touch', () => {
  test.use({ hasTouch: true })

  test('drags a point of a curve with a finger, which does not scroll the panel', async ({ page }) => {
    await openSample(page)
    await section(page, 'Effects')
    await page.getByRole('switch', { name: 'Curves' }).click()
    const graph = page.getByTestId('curve-graph')
    await expect(page.getByTestId('histogram')).toBeAttached()
    await graph.scrollIntoViewIfNeeded()
    const plain = await pixels(page)
    const box = (await graph.boundingBox())!
    const at = (x: number, y: number) => ({ x: box.x + (x / 255) * box.width, y: box.y + (1 - y / 255) * box.height })
    const cdp = await page.context().newCDPSession(page)
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', point?: { x: number; y: number }) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints: point ? [point] : [] })

    await touch('touchStart', at(128, 128))
    for (let step = 1; step <= 8; step++) await touch('touchMove', at(128, 128 + step * 8))
    await touch('touchEnd')
    await redrawn(page, plain)
    await expect(setting(page, 'Input')).toHaveValue('128')
    await expect(setting(page, 'Output')).toHaveValue('192')
    expect((await graph.boundingBox())!.y).toBe(box.y)

    // A finger takes a point from further off than a mouse does.
    await touch('touchStart', { x: at(128, 192).x + 18, y: at(128, 192).y })
    await touch('touchMove', at(128, 64))
    await touch('touchEnd')
    await expect(setting(page, 'Output')).toHaveValue('64')
    await expect(graph.getByRole('button')).toHaveCount(3)
    await undo(page).click()
    await undo(page).click()
    await expect.poll(() => pixels(page)).toBe(plain)
  })
})

test('turns the cutout back off when what turned it on is undone', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('portraitator-cutout', 'on'))
  await openSample(page)
  await section(page, 'Cutout')
  const cutOut = page.getByRole('switch', { name: 'Cut out person' })
  const everything = async () => {
    await button(page, 'Main menu').click()
    await page.getByRole('menuitem', { name: 'Reset everything' }).click()
  }
  for (const reset of [everything, () => button(page, 'Reset cutout settings').click()]) {
    await cutOut.click()
    await expect(cutOut).not.toBeChecked()
    await reset()
    await expect(cutOut).toBeChecked()
    await undo(page).click()
    await expect(cutOut).not.toBeChecked()
    await redo(page).click()
    await expect(cutOut).toBeChecked()
  }
})

test('ends the hold of a curve point when a change is undone under it', async ({ page }) => {
  await openSample(page)
  await section(page, 'Effects')
  await page.getByRole('switch', { name: 'Curves' }).click()
  const graph = page.getByTestId('curve-graph')
  await expect(page.getByTestId('histogram')).toBeAttached()
  await graph.scrollIntoViewIfNeeded()
  const plain = await pixels(page)
  const box = (await graph.boundingBox())!
  const at = (x: number, y: number) => [box.x + (x / 255) * box.width, box.y + (1 - y / 255) * box.height] as const
  for (const held of [false, true]) {
    // Undone after the point has been moved, and while one that was there is only held.
    if (held) await page.mouse.click(...at(128, 128))
    await page.mouse.move(...at(128, 128))
    await page.mouse.down()
    if (!held) await page.mouse.move(...at(128, 200), { steps: 4 })
    await page.keyboard.press('Control+z')
    await expect(graph.getByRole('button', { name: /^Point/ })).toHaveCount(2)
    await page.mouse.move(...at(128, 60), { steps: 4 })
    await page.mouse.up()
    await expect(graph.getByRole('button', { name: /^Point/ })).toHaveCount(2)
    await expect.poll(() => pixels(page)).toBe(plain)
  }
})

test('offers the import dialog where the page cannot read the clipboard', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator.clipboard, 'readText', { value: undefined }))
  await openSample(page)
  await button(page, 'Main menu').click()
  await page.getByRole('menuitem', { name: 'Paste settings' }).click()
  await expect(page.getByRole('dialog', { name: 'Import a look' })).toBeVisible()
})

test('lets the drawing worker go of the histogram once the curves are out of sight', async ({ page }) => {
  await page.addInitScript(() => {
    const released: string[] = []
    Object.assign(window, { released })
    const post = Worker.prototype.postMessage
    Worker.prototype.postMessage = function (this: Worker, message: { type?: string; channel?: string }, options?: StructuredSerializeOptions) {
      if (message.type === 'dispose') released.push(message.channel!)
      post.call(this, message, options)
    } as typeof post
  })
  await openSample(page)
  const released = () =>
    page.evaluate(() => (window as unknown as { released: string[] }).released.filter((channel) => channel === 'histogram').length)
  await section(page, 'Effects')
  await page.getByRole('switch', { name: 'Curves' }).click()
  await expect(page.getByTestId('histogram')).toBeAttached()
  const before = await released()
  await section(page, 'Style')
  await expect.poll(released).toBeGreaterThan(before)
  // And counts again when they are back.
  await section(page, 'Effects')
  await expect(page.getByTestId('histogram')).toBeAttached()
})

test('adds a point to a curve from the keyboard, where there is most room for one', async ({ page }) => {
  await openSample(page)
  await section(page, 'Effects')
  await page.getByRole('switch', { name: 'Curves' }).click()
  const points = page.getByTestId('curve-graph').getByRole('button', { name: /^Point/ })
  const add = page.getByRole('button', { name: 'Add point to RGB curve' })
  await add.focus()
  await page.keyboard.press('Enter')
  await expect(points).toHaveCount(3)
  await expect(points.nth(1)).toBeFocused()
  await expect(points.nth(1)).toHaveAccessibleName('Point 2, input 128, output 128')
  const plain = await pixels(page)
  await page.keyboard.press('Shift+ArrowUp')
  await redrawn(page, plain)
  for (let added = 3; added < 8; added++) await add.click()
  await expect(points).toHaveCount(8)
  await expect(add).toBeDisabled()
})

/** A graphics processor that takes 150ms over every frame of the preview. */
const slowProcessor = `
const wait = WebGL2RenderingContext.prototype.clientWaitSync
const since = new WeakMap()
WebGL2RenderingContext.prototype.clientWaitSync = function (sync, ...rest) {
  if (!since.has(sync)) since.set(sync, performance.now())
  return performance.now() - since.get(sync) < 150 ? this.TIMEOUT_EXPIRED : wait.call(this, sync, ...rest)
}`

test('draws smaller while a slider is dragged on a slow graphics processor, and in full after', async ({ page }) => {
  await inDrawingWorker(page, slowProcessor)
  await openSample(page)
  const width = () => artwork(page).evaluate((canvas: HTMLCanvasElement) => canvas.width)
  const box = () => artwork(page).boundingBox()
  const full = await width()
  const before = await pixels(page)
  const track = (await page.locator('[data-slot="slider-track"]').first().boundingBox())!
  const y = track.y + track.height / 2
  let x = track.x + track.width * 0.3
  await page.mouse.move(x, y)
  await page.mouse.down()
  await expect
    .poll(async () => {
      await page.mouse.move((x += 2), y)
      return width()
    })
    .toBeLessThan(full)
  const small = await box()
  // Held still, the drag rests, and the picture is drawn in full.
  await expect.poll(width).toBe(full)
  // Only sharpness differs: the small picture lay just where the full one does.
  expect(await box()).toEqual(small)
  await expect(artwork(page)).toHaveAttribute('aria-busy', 'false')
  await expect
    .poll(async () => {
      await page.mouse.move((x += 2), y)
      return width()
    })
    .toBeLessThan(full)
  await page.mouse.up()
  await expect(artwork(page)).toHaveAttribute('aria-busy', 'false')
  expect(await width()).toBe(full)
  await redrawn(page, before)
})

test('draws in full while dragged when the artwork is compared with the photo', async ({ page }) => {
  await inDrawingWorker(page, slowProcessor)
  await openSample(page)
  const width = () => artwork(page).evaluate((canvas: HTMLCanvasElement) => canvas.width)
  await button(page, 'Compare').click()
  const full = await width()
  const track = (await page.locator('[data-slot="slider-track"]').first().boundingBox())!
  const y = track.y + track.height / 2
  await page.mouse.move(track.x + track.width * 0.3, y)
  await page.mouse.down()
  const seen = new Set<number>()
  for (let step = 1; step <= 40; step++) {
    await page.mouse.move(track.x + track.width * (0.3 + step / 100), y)
    await page.waitForTimeout(25)
    seen.add(await width())
  }
  await page.mouse.up()
  expect([...seen]).toEqual([full])
})

test('closes a color picker at once when undo hides its setting', async ({ page }) => {
  await openSample(page)
  await section(page, 'Colors')
  await page.getByRole('switch', { name: 'Accent color' }).click()
  await page.getByRole('button', { name: /^Accent: / }).click()
  const picker = page.getByRole('dialog', { name: 'Accent' })
  await expect(picker).toBeVisible()
  await page.keyboard.press('Control+z')
  // Not waited for: the setting is still fading, and its picker must be gone already.
  expect(await picker.count()).toBe(0)
  await expect(page.getByRole('switch', { name: 'Accent color' })).not.toBeChecked()
})

test('sets the photo behind the style while it is drawn, also with the cutout switched off', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('portraitator-cutout', 'on'))
  await openSample(page)
  await card(page, 'Classic ASCII').click()
  await chooseMode(page, 'Blurred photo')
  await section(page, 'Cutout')
  await page.getByRole('switch', { name: 'Cut out person' }).click()
  await section(page, 'Layers')
  const before = await pixels(page)
  await expect(setting(page, 'Softness')).toBeEnabled()
  await enter(page, 'Background opacity', '30')
  expect(await pixels(page)).not.toBe(before)
})

test('leaves the crop open when what is pasted holds no settings, and keeps it when they do', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await openSample(page)
  const menu = async (name: string) => {
    await button(page, 'Main menu').click()
    await page.getByRole('menuitem', { name }).click()
  }
  await menu('Copy settings')
  const settings = await page.evaluate(() => navigator.clipboard.readText())
  await page.getByRole('toolbar', { name: 'Tools' }).getByRole('button', { name: 'Crop' }).click()
  const crop = page.getByTestId('crop')
  await expect(crop).toBeVisible()
  await page.evaluate(() => navigator.clipboard.writeText('a shopping list'))
  await menu('Paste settings')
  const dialog = page.getByRole('dialog', { name: 'Import a look' })
  await expect(dialog).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(crop).toBeVisible()
  await page.evaluate((text) => navigator.clipboard.writeText(text), settings)
  await menu('Paste settings')
  await expect(crop).toHaveCount(0)
})

test('sets the light, texture and grain of the photo, each live and back again by its reset', async ({ page }) => {
  await openSample(page)
  await card(page, 'Classic ASCII').click()
  await section(page, 'Photo')
  for (const [name, value] of [['Exposure', '1'], ['Highlights', '-60'], ['Shadows', '60'], ['Clarity', '80'], ['Noise reduction', '80']] as const) {
    const before = await pixels(page)
    await enter(page, name, value)
    await button(page, `Reset ${name}`).click()
    await expect(setting(page, name)).toHaveValue(/^0(\.0+)?$/)
    await expect.poll(() => pixels(page), name).toBe(before)
  }
  await enter(page, 'Exposure', '1')
  await button(page, 'Reset photo settings').click()
  await expect(setting(page, 'Exposure')).toHaveValue(/^0(\.0+)?$/)
})

/** The artwork's size in pixels. */
const shape = (page: Page) => artwork(page).evaluate((canvas: HTMLCanvasElement) => canvas.width / canvas.height)

test('turns and mirrors the photo, each one step to undo, and gives it back by the reset', async ({ page }) => {
  await openSample(page)
  await card(page, 'Classic ASCII').click()
  await section(page, 'Crop')
  const before = await pixels(page)
  const ratio = await shape(page)
  await button(page, 'Flip horizontally').click()
  const flipped = await redrawn(page, before)
  await button(page, 'Rotate right').click()
  await redrawn(page, flipped)
  await expect.poll(() => shape(page)).toBeCloseTo(1 / ratio, 1)
  await undo(page).click()
  await expect.poll(() => pixels(page)).toBe(flipped)
  await button(page, 'Reset crop settings').click()
  await expect.poll(() => pixels(page)).toBe(before)
})

test('tilts the picture while the angle is dragged, and draws it where the drag rests', async ({ page }) => {
  await openSample(page)
  await card(page, 'Classic ASCII').click()
  await section(page, 'Crop')
  const before = await pixels(page)
  const tilted = () => artwork(page).evaluate((canvas) => getComputedStyle(canvas.parentElement!.parentElement!).transform)
  const thumb = await straightenTrack(page)
  const y = thumb.y + thumb.height / 2
  await page.mouse.move(thumb.x + thumb.width / 2, y)
  await page.mouse.down()
  await page.mouse.move(thumb.x + thumb.width * 0.7, y, { steps: 4 })
  await expect(setting(page, 'Straighten'), 'the press missed the slider').not.toHaveValue('0.0')
  await expect.poll(tilted).not.toBe('none')
  expect(await pixels(page)).toBe(before)
  await expect(page.getByTestId('level')).toBeVisible()
  // Held still, the drag rests, and the angle is drawn.
  await expect.poll(tilted).toBe('none')
  await redrawn(page, before)
  await page.mouse.up()
  await expect(page.getByTestId('level')).toHaveCount(0)
  await expect(setting(page, 'Straighten')).not.toHaveValue('0.0')
  await undo(page).click()
  await expect.poll(() => pixels(page)).toBe(before)
})

test('keeps the picture tilted until the angle it was given is drawn', async ({ page }) => {
  await page.addInitScript(() => {
    const held: (() => void)[] = []
    const post = Worker.prototype.postMessage
    Object.assign(window, {
      held,
      release: () => {
        Worker.prototype.postMessage = post
        held.splice(0).forEach((send) => send())
      },
      hold: () => {
        Worker.prototype.postMessage = function (this: Worker, message: { type?: string; channel?: string }, options?: StructuredSerializeOptions) {
          if (message.type === 'draw' && message.channel === 'preview') held.push(() => post.call(this, message, options))
          else post.call(this, message, options)
        } as typeof post
      },
    })
  })
  await openSample(page)
  await card(page, 'Classic ASCII').click()
  await section(page, 'Crop')
  const before = await pixels(page)
  const tilted = () => artwork(page).evaluate((canvas) => getComputedStyle(canvas.parentElement!.parentElement!).transform)
  await page.evaluate(() => (window as unknown as { hold(): void }).hold())
  const angle = page.getByRole('textbox', { name: 'Straighten value' })
  await angle.fill('8')
  await angle.press('Enter')
  await expect.poll(() => page.evaluate(() => (window as unknown as { held: unknown[] }).held.length)).toBeGreaterThan(0)
  // The angle is taken, and the picture drawn is still the one before it.
  expect(await tilted()).not.toBe('none')
  expect(await pixels(page)).toBe(before)
  await page.evaluate(() => (window as unknown as { release(): void }).release())
  await redrawn(page, before)
  await expect.poll(tilted).toBe('none')
})

test('straightens and turns while cropping, which Cancel gives up', async ({ page }) => {
  await openSample(page)
  const before = await pixels(page)
  await page.getByRole('toolbar', { name: 'Tools' }).getByRole('button', { name: 'Crop' }).click()
  await setting(page, 'Straighten').fill('20')
  await setting(page, 'Straighten').press('Enter')
  await button(page, 'Rotate right').click()
  const photo = page.getByTestId('crop').locator('canvas')
  await expect.poll(() => photo.evaluate((canvas) => getComputedStyle(canvas).transform)).not.toBe('none')
  await button(page, 'Cancel').click()
  await expect.poll(() => pixels(page)).toBe(before)
})

test('brushes the person where the pointer is on a turned photo', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('portraitator-cutout', 'on'))
  await openSample(page)
  await card(page, 'Classic ASCII').click()
  await section(page, 'Crop')
  const before = await pixels(page)
  await button(page, 'Rotate right').click()
  await redrawn(page, before)
  await section(page, 'Cutout')
  await button(page, 'Refine edges').click()
  /** The mask as a project keeps it, in the photo's own pixels. */
  const saved = async () => {
    await button(page, 'Main menu').click()
    const download = page.waitForEvent('download')
    await page.getByRole('menuitem', { name: 'Save project' }).click()
    return JSON.parse(await readFile(await (await download).path(), 'utf8')) as { mask: string; turn: object }
  }
  const was = await saved()
  expect(was.turn).toEqual({ rotate: 90 })
  const area = (await page.getByTestId('brush').boundingBox())!
  const shown = await pixels(page)
  // Down the middle of the left half.
  await page.mouse.move(area.x + area.width * 0.3, area.y + area.height * 0.3)
  await page.mouse.down()
  await page.mouse.move(area.x + area.width * 0.3, area.y + area.height * 0.7, { steps: 8 })
  await page.mouse.up()
  await redrawn(page, shown)
  const now = await saved()
  const erased = await page.evaluate(
    async ([one, other]) => {
      const read = async (url: string) => {
        const image = await createImageBitmap(await (await fetch(url)).blob())
        const context = new OffscreenCanvas(image.width, image.height).getContext('2d')!
        context.drawImage(image, 0, 0)
        return context.getImageData(0, 0, image.width, image.height)
      }
      const [before, after] = [await read(one!), await read(other!)]
      let [left, top, right, bottom] = [1, 1, 0, 0]
      for (let i = 0; i < after.data.length; i += 4) {
        if (before.data[i]! - after.data[i]! < 128) continue
        const [x, y] = [((i / 4) % after.width) / after.width, Math.floor(i / 4 / after.width) / after.height]
        ;[left, top, right, bottom] = [Math.min(left, x), Math.min(top, y), Math.max(right, x), Math.max(bottom, y)]
      }
      return { left, top, right, bottom }
    },
    [was.mask, now.mask],
  )
  // Turned right, a line down the left of the picture lies across the lower part of the photo.
  expect((erased.top + erased.bottom) / 2).toBeGreaterThan(0.62)
  expect((erased.top + erased.bottom) / 2).toBeLessThan(0.78)
  expect(erased.right - erased.left).toBeGreaterThan(2 * (erased.bottom - erased.top))
})

/** A picture of one color, as a file to choose. */
const pictureFile = async (page: Page, color: string) => ({
  name: 'backdrop.png',
  mimeType: 'image/png',
  buffer: Buffer.from(
    await page.evaluate(async (fill) => {
      const canvas = new OffscreenCanvas(64, 48)
      const context = canvas.getContext('2d')!
      context.fillStyle = fill
      context.fillRect(0, 0, 64, 48)
      return [...new Uint8Array(await (await canvas.convertToBlob()).arrayBuffer())]
    }, color),
  ),
})

test('puts a color, a gradient and the user’s own picture behind the person', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('portraitator-cutout', 'on'))
  await openSample(page)
  await card(page, 'Classic ASCII').click()
  let before = await pixels(page)
  await chooseMode(page, 'Color')
  await button(page, 'Background color: #000000').click()
  await page.getByRole('dialog', { name: 'Background color' }).getByRole('textbox').fill('#204080')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Escape')
  before = await redrawn(page, before)
  await choose(page, 'Mode', 'Gradient')
  before = await redrawn(page, before)
  await enter(page, 'Angle', '90')

  await choose(page, 'Mode', 'Your picture')
  await expect(page.getByText('This look uses a picture of your own, which is not part of it. Choose one.')).toBeVisible()
  before = await pixels(page)
  const chooser = page.waitForEvent('filechooser')
  await page.locator('#settings').getByRole('button', { name: 'Choose picture' }).click()
  await (await chooser).setFiles(await pictureFile(page, '#336699'))
  before = await redrawn(page, before)
  await enter(page, 'Background opacity', '40')
  await redrawn(page, before)
  await button(page, 'Remove').click()
  await expect(page.locator('#settings').getByRole('button', { name: 'Choose picture' })).toBeVisible()
  await undo(page).click()
  await expect(button(page, 'Change picture')).toBeVisible()
})

test('says so when the artwork is lost in its background, and puts that right at a press', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('portraitator-cutout', 'on'))
  await openSample(page)
  await card(page, 'Classic ASCII').click()
  const notice = page.getByText('The artwork is hard to see against this background.')
  await expect(notice).toHaveCount(0)
  await chooseMode(page, 'Color')
  await expect(notice).toHaveCount(0)
  await button(page, 'Background color: #000000').click()
  await page.getByRole('dialog', { name: 'Background color' }).getByRole('textbox').fill('#FFFFFF')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Escape')
  await expect(notice).toBeVisible()
  const lost = await pixels(page)
  await button(page, 'Raise contrast').click()
  await expect(notice).toHaveCount(0)
  await redrawn(page, lost)
})

test('asks for a picture when a shared look uses one, and says in the dialog that the link has none', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('portraitator-cutout', 'on'))
  await openSample(page)
  await chooseMode(page, 'Your picture')
  await button(page, 'Share').click()
  await expect(page.getByRole('dialog')).toContainText('Your background picture is not in it')
  await page.keyboard.press('Escape')
  const asked = page.getByText('This look uses a background picture of your own.')
  await expect(asked).toBeVisible()
  const chooser = page.waitForEvent('filechooser')
  await page.locator('[data-sonner-toast]').getByRole('button', { name: 'Choose picture' }).click()
  await (await chooser).setFiles(await pictureFile(page, '#884422'))
  await expect(asked).toHaveCount(0)
})

test('lays a grid over the photo while the angle is dragged on the crop', async ({ page }) => {
  await openSample(page)
  await page.getByRole('toolbar', { name: 'Tools' }).getByRole('button', { name: 'Crop' }).click()
  const level = page.getByTestId('crop').getByTestId('level')
  await expect(level).toHaveCount(0)
  const track = await straightenTrack(page)
  await page.mouse.move(track.x + track.width / 2, track.y + track.height / 2)
  await page.mouse.down()
  await page.mouse.move(track.x + track.width * 0.6, track.y + track.height / 2, { steps: 3 })
  await expect(setting(page, 'Straighten'), 'the press missed the slider').not.toHaveValue('0.0')
  await expect(level).toBeVisible()
  await page.mouse.up()
  await expect(level).toHaveCount(0)
})

test('fills the zoom of the crop from 100 percent', async ({ page }) => {
  await openSample(page)
  await section(page, 'Crop')
  const slider = page.getByRole('slider', { name: 'Zoom' })
  const filled = () =>
    page
      .locator('[data-slot="slider"]', { has: slider })
      .locator('[data-slot="slider-range"]')
      .evaluate((range) => Math.round(range.getBoundingClientRect().width))
  await expect.poll(filled).toBe(0)
  await slider.focus()
  await slider.press('ArrowRight')
  await expect.poll(filled).toBeLessThan(10)
})

test('brings the settings of an effect that was switched on into sight, and only then', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 620 })
  await openSample(page)
  await section(page, 'Effects')
  const curves = page.getByRole('switch', { name: 'Curves' })
  const graph = page.getByTestId('curve-graph')
  const panel = page.locator('[data-slot="scroll-area-viewport"]', { has: curves })
  const scrolled = () => panel.evaluate((element) => element.scrollTop)
  const row = () => curves.boundingBox().then((box) => box!.y)
  // Its row at the foot of the panel, where its settings open out of sight.
  await curves.evaluate((element) => element.closest('li')!.scrollIntoView({ block: 'end' }))
  const before = await scrolled()
  await curves.click()
  await expect(graph).toBeInViewport({ ratio: 0.95 })
  await expect(curves).toBeInViewport()
  expect(await scrolled()).toBeGreaterThan(before)

  // Opened by undo and redo, the panel stays where it is.
  await undo(page).click()
  await expect(graph).toHaveCount(0)
  await panel.evaluate((element) => (element.scrollTop = 0))
  await redo(page).click()
  await expect(graph).toBeAttached()
  await page.waitForTimeout(500)
  expect(await scrolled()).toBe(0)

  // Switched on where its settings already fit, nothing moves.
  await curves.click()
  await expect(graph).toHaveCount(0)
  await curves.evaluate((element) => element.closest('li')!.scrollIntoView({ block: 'start' }))
  await page.waitForTimeout(500)
  const [still, at] = [await scrolled(), await row()]
  await curves.click()
  await expect(graph).toBeAttached()
  await page.waitForTimeout(500)
  expect(await scrolled()).toBe(still)
  expect(await row()).toBe(at)
})

for (const width of [1440, 900, 390]) {
  test(`has no serious accessibility problem in the photo, crop and background controls at ${width}px, in both themes`, async ({ page }) => {
    // A notice that is fading out would be judged in its half-drawn colors.
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.setViewportSize({ width, height: 900 })
    await page.addInitScript(() => localStorage.setItem('portraitator-cutout', 'on'))
    await openSample(page)
    for (const theme of ['dark', 'light']) {
      await page.evaluate((dark) => document.documentElement.classList.toggle('dark', dark), theme === 'dark')
      await section(page, 'Photo')
      expect(await seriousProblems(page), `photo, ${theme}`).toEqual([])
      await section(page, 'Crop')
      expect(await seriousProblems(page), `crop, ${theme}`).toEqual([])
      await background(page)
      for (const mode of ['Gradient', 'Your picture']) {
        await choose(page, 'Mode', mode)
        await expect(page.getByRole('listbox')).toHaveCount(0)
        expect(await seriousProblems(page), `${mode}, ${theme}`).toEqual([])
      }
    }
  })
}

test('chooses the background and turns the photo by keyboard alone', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('portraitator-cutout', 'on'))
  await openSample(page)
  await background(page)
  const mode = page.getByRole('combobox', { name: 'Mode', exact: true })
  await mode.focus()
  await page.keyboard.press('Enter')
  // The list takes the focus a frame after it opens; keys that come sooner go to the field.
  const option = (name: string) => page.getByRole('option', { name, exact: true })
  await expect(option('Look color')).toBeFocused()
  await page.keyboard.type('Gradient')
  await expect(option('Gradient')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(mode).toContainText('Gradient')
  const radial = page.getByRole('button', { name: 'Radial' }).or(page.getByRole('radio', { name: 'Radial' }))
  await page.getByRole('button', { name: 'Linear' }).or(page.getByRole('radio', { name: 'Linear' })).focus()
  await page.keyboard.press('ArrowRight')
  await expect(radial).toBeFocused()
  await page.keyboard.press('Space')
  await expect(page.getByRole('textbox', { name: 'Angle value' })).toHaveCount(0)

  await section(page, 'Crop')
  await button(page, 'Rotate right').focus()
  const before = await pixels(page)
  await page.keyboard.press('Enter')
  await redrawn(page, before)
})

/** Chooses a square picture of one color as the background, and waits for it to be drawn. */
async function choosePictureOf(page: Page, edge: number, color: string): Promise<void> {
  const before = await pixels(page)
  await page.evaluate(
    async ([edge, color]) => {
      const canvas = new OffscreenCanvas(edge, edge)
      const context = canvas.getContext('2d')!
      context.fillStyle = color
      context.fillRect(0, 0, edge, edge)
      const held = new DataTransfer()
      held.items.add(new File([await canvas.convertToBlob()], 'picture.png', { type: 'image/png' }))
      const input = document.querySelector<HTMLInputElement>('input[aria-label="Background picture"]')!
      input.files = held.files
      input.dispatchEvent(new Event('change', { bubbles: true }))
    },
    [edge, color] as const,
  )
  await redrawn(page, before)
}

test('keeps the pixels of one background picture, however many were tried, and brings each back', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('portraitator-cutout', 'on'))
  await openSample(page)
  await chooseMode(page, 'Your picture')
  const session = await page.context().newCDPSession(page)
  const held = async () => {
    await session.send('HeapProfiler.collectGarbage')
    return (await session.send('Runtime.getHeapUsage')).backingStorageSize
  }
  await choosePictureOf(page, 2048, '#ff0000')
  const first = await pixels(page)
  const before = await held()
  for (const color of ['#00ff00', '#0000ff', '#ffff00', '#00ffff', '#ff00ff', '#884400', '#448800', '#004488']) await choosePictureOf(page, 2048, color)
  // Each is 16 MB decoded. React holds on to the one or two before; the history must hold none.
  await expect.poll(async () => (await held()) - before).toBeLessThan(40e6)
  for (let step = 0; step < 8; step++) await undo(page).click()
  await expect.poll(() => pixels(page)).toBe(first)
})

/**
 * The background with a small picture chosen, and ways to choose a large one, which takes long to
 * decode, or a small one, without waiting for it.
 */
async function withPictures(page: Page) {
  await page.addInitScript(() => localStorage.setItem('portraitator-cutout', 'on'))
  await openSample(page)
  await chooseMode(page, 'Your picture')
  await choosePictureOf(page, 64, '#ff0000')
  await page.evaluate(async () => {
    const file = async (edge: number, color: string) => {
      const canvas = new OffscreenCanvas(edge, edge)
      const context = canvas.getContext('2d')!
      context.fillStyle = color
      context.fillRect(0, 0, edge, edge)
      return new File([await canvas.convertToBlob()], `${edge}.png`, { type: 'image/png' })
    }
    Object.assign(window, { large: await file(4096, '#00ff00'), small: await file(64, '#0000ff') })
  })
  return (name: 'large' | 'small') =>
    page.evaluate((name) => {
      const held = new DataTransfer()
      held.items.add((window as unknown as Record<string, File>)[name]!)
      const input = document.querySelector<HTMLInputElement>('input[aria-label="Background picture"]')!
      input.files = held.files
      input.dispatchEvent(new Event('change', { bubbles: true }))
    }, name)
}

const noPicture = (page: Page) => page.locator('#settings').getByRole('button', { name: 'Choose picture' })

test('lets a slower, older choice of a background picture not take over a newer one', async ({ page }) => {
  const give = await withPictures(page)
  const red = await pixels(page)
  await give('large')
  await give('small')
  const blue = await redrawn(page, red)
  await page.waitForTimeout(3000)
  expect(await pixels(page)).toBe(blue)
})

test('does not bring back a background picture that was removed while another was on its way', async ({ page }) => {
  const give = await withPictures(page)
  await give('large')
  await button(page, 'Remove').click()
  await page.waitForTimeout(3000)
  await expect(noPicture(page)).toBeVisible()
})

/** Holds back the pictures sent off to be decoded, until `release`. */
const holdDecoding = (page: Page) =>
  page.evaluate(() => {
    const held: (() => void)[] = []
    const post = Worker.prototype.postMessage
    Worker.prototype.postMessage = function (this: Worker, message: unknown, options?: StructuredSerializeOptions) {
      if (message instanceof Blob) held.push(() => post.call(this, message, options))
      else post.call(this, message, options)
    } as typeof post
    Object.assign(window, {
      held,
      release: () => {
        Worker.prototype.postMessage = post
        held.splice(0).forEach((send) => send())
      },
    })
  })

test('gives up a background picture that was on its way when everything is reset', async ({ page }) => {
  const give = await withPictures(page)
  await button(page, 'Remove').click()
  await holdDecoding(page)
  await give('large')
  await expect.poll(() => page.evaluate(() => (window as unknown as { held: unknown[] }).held.length)).toBe(1)
  await button(page, 'Main menu').click()
  await page.getByRole('menuitem', { name: 'Reset everything' }).click()
  await page.evaluate(() => (window as unknown as { release(): void }).release())
  await page.waitForTimeout(4000)
  await choose(page, 'Mode', 'Your picture')
  await expect(noPicture(page)).toBeVisible()
})

test('ends the decoding of a background picture that undo has moved past', async ({ page }) => {
  await page.addInitScript(() => {
    const terminate = Worker.prototype.terminate
    Worker.prototype.terminate = function (this: Worker) {
      Object.assign(this, { ended: true })
      terminate.call(this)
    }
  })
  await withPictures(page)
  await choosePictureOf(page, 64, '#0000ff')
  await page.evaluate(() => {
    const sent: (Worker & { ended?: boolean })[] = []
    const post = Worker.prototype.postMessage
    Worker.prototype.postMessage = function (this: Worker, message: unknown, options?: StructuredSerializeOptions) {
      if (message instanceof Blob) sent.push(this)
      else post.call(this, message, options)
    } as typeof post
    Object.assign(window, { sent })
  })
  const ended = () => page.evaluate(() => (window as unknown as { sent: { ended?: boolean }[] }).sent.map((worker) => worker.ended === true))
  await undo(page).click()
  await expect.poll(ended).toEqual([false])
  await button(page, 'Redo').click()
  await expect.poll(ended).toEqual([true])
})

test('gives up a background picture that was on its way when another photo is opened', async ({ page }) => {
  const give = await withPictures(page)
  await button(page, 'Remove').click()
  await give('large')
  await page.getByLabel('Photo file').setInputFiles(portrait)
  await page.waitForTimeout(4000)
  await expect(noPicture(page)).toBeVisible()
})

for (const [width, height] of [[1440, 900], [390, 844]] as const) {
  test(`shows one section of the settings at its full width in every frame of a switch, at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await openSample(page)
    // A section that was scrolled down starts at its top when it is shown again.
    await section(page, 'Photo')
    // The section that is leaving stays in the document, hidden, until the next frame.
    const viewport = page.locator('#settings [role="tabpanel"] [data-slot="scroll-area-viewport"]').filter({ visible: true })
    await viewport.evaluate((element) => (element.scrollTop = element.scrollHeight))
    await section(page, 'Style')
    for (const name of ['Layers', 'Colors', 'Effects', 'Photo', 'Cutout', 'Crop', 'Style']) {
      const frames = await page.getByRole('tab', { name: new RegExp(`^${name}`) }).evaluate(async (tab) => {
        const seen: { widths: number[]; focused: boolean }[] = []
        const look = () =>
          seen.push({
            widths: [...document.querySelectorAll('#settings [role="tabpanel"]')]
              .map((panel) => panel.getBoundingClientRect().width)
              .filter((width) => width > 0),
            focused: document.activeElement === tab,
          })
        ;(tab as HTMLElement).focus()
        ;(tab as HTMLElement).click()
        for (let frame = 0; frame < 12; frame++) {
          await new Promise(requestAnimationFrame)
          look()
        }
        return seen
      })
      const full = frames.at(-1)!.widths[0]!
      for (const [frame, { widths, focused }] of frames.entries()) {
        expect(widths, `${name}, frame ${frame}`).toEqual([full])
        expect(focused, `${name}, frame ${frame}`).toBe(true)
      }
      expect(await viewport.evaluate((element) => element.scrollTop), name).toBe(0)
    }
  })
}

test('keeps the settings in sight while the page around them takes no input', async ({ page }) => {
  await openSample(page)
  // As a dialog does to everything behind it.
  await page.evaluate(() => ((document.querySelector('#settings')!.parentElement as HTMLElement).inert = true))
  await expect(page.locator('#settings [role="tabpanel"]')).toBeVisible()
})

test('asks for the background picture again, and holds no export, when it cannot be decoded once more', async ({ page }) => {
  // The worker that decodes pictures fails from the moment the page says so.
  await page.addInitScript(() => {
    localStorage.setItem('portraitator-cutout', 'on')
    window.Worker = class extends Worker {
      postMessage(message: unknown, options?: unknown) {
        if (message instanceof Blob && (window as { broken?: boolean }).broken) {
          setTimeout(() => this.dispatchEvent(new ErrorEvent('error', { message: 'broken' })))
        } else super.postMessage(message, options as StructuredSerializeOptions)
      }
    }
  })
  await openSample(page)
  await chooseMode(page, 'Your picture')
  await choosePictureOf(page, 64, '#ff0000')
  await choosePictureOf(page, 64, '#00ff00')
  await page.evaluate(() => Object.assign(window, { broken: true }))
  await undo(page).click()
  await expect(page.getByText('The background picture could not be opened again.')).toBeVisible()
  await expect(page.locator('#settings').getByRole('button', { name: 'Choose picture' })).toBeVisible()

  await button(page, 'Export').click()
  const download = page.waitForEvent('download', { timeout: 30_000 })
  await page.getByRole('dialog').getByRole('button', { name: /^Download/ }).click()
  await download
})
