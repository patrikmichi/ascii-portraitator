import { expect as baseExpect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

// Software WebGL draws large files slowly.
const expect = baseExpect.configure({ timeout: 90_000 })

const portrait = fileURLToPath(new URL('../../../public/samples/grey-studio.jpg', import.meta.url))

test.beforeEach(({ page }) =>
  page.addInitScript(() => localStorage.setItem('portraitator-cutout', 'off')),
)

const artwork = (page: Page) => page.getByTestId('artwork')
const pixels = (page: Page) => artwork(page).evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL())
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const dialog = (page: Page) => page.getByRole('dialog')
/** The heading of the settings, which is the name of the chosen look. */
const lookName = (page: Page) => page.getByRole('complementary').getByRole('heading', { level: 2 })

async function open(page: Page, look = 'Classic ASCII') {
  await page.goto('/')
  await page.getByLabel('Photo file').setInputFiles(portrait)
  // The sample the editor opens with gives way to the file.
  await expect(page.getByRole('group', { name: 'Canvas, grey-studio.jpg' })).toBeVisible()
  await page.getByRole('radio', { name: look, exact: true }).click()
  await expect(artwork(page)).toBeVisible()
  // The picture is drawn again once the faces are found, which the looks' previews wait for.
  await expect(page.getByRole('radio', { name: look, exact: true }).locator('canvas')).toBeVisible()
  // The picture of this look, not of the one before it.
  await expect(artwork(page)).toHaveAttribute('aria-busy', 'false')
}

async function download(page: Page, name = 'Download') {
  const [file] = await Promise.all([page.waitForEvent('download'), button(page, name).click()])
  return { name: file.suggestedFilename(), bytes: await readFile(await file.path()) }
}

test('downloads every format, each as what its name says', async ({ page }) => {
  await open(page)
  await button(page, 'Export').click()
  const starts = {
    PNG: ['png', '\x89PNG'],
    JPG: ['jpg', '\xff\xd8\xff'],
    WebP: ['webp', 'RIFF'],
    SVG: ['svg', '<svg'],
    Text: ['txt', ''],
    'Style grid': ['png', '\x89PNG'],
  }
  for (const [format, [extension, start]] of Object.entries(starts)) {
    await button(page, format).click()
    const file = await download(page)
    expect(file.name, format).toMatch(new RegExp(`^grey-studio-.+\\.${extension}$`))
    expect(file.bytes.length, format).toBeGreaterThan(1000)
    expect(file.bytes.toString('latin1', 0, start!.length), format).toBe(start)
  }
})

test('copies the text that it downloads, and a picture', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await open(page)
  await button(page, 'Export').click()
  await button(page, 'Text').click()
  const file = await download(page)
  await button(page, 'Copy text').click()
  // The clipboard of Windows ends its lines in its own way.
  await expect
    .poll(() => page.evaluate(async () => (await navigator.clipboard.readText()).replaceAll('\r\n', '\n')))
    .toBe(file.bytes.toString())

  await button(page, 'PNG').click()
  await button(page, 'Copy picture').click()
  await expect
    .poll(() => page.evaluate(async () => (await navigator.clipboard.read()).flatMap((item) => item.types)))
    .toContain('image/png')
})

test('opens from the keyboard, and offers only what the style can be', async ({ page }) => {
  await open(page, 'Screenprint')
  await page.keyboard.press('ControlOrMeta+e')
  await expect(button(page, 'Text')).toBeDisabled()
  await expect(button(page, 'SVG')).toBeDisabled()
  await expect(dialog(page)).toContainText('Text and SVG are available for ASCII, block and Braille styles.')
  await page.keyboard.press('Escape')
  await expect(dialog(page)).toBeHidden()
})

test('passes a look to another browser profile, without the photo', async ({ page, browser }) => {
  await open(page, 'Braille cyan')
  await button(page, 'Share').click()
  // The editor is served from this computer, so there is no link that would open elsewhere.
  await expect(dialog(page)).toContainText('a link to it would open nowhere else')
  const look = await dialog(page).getByRole('textbox', { name: 'Look', exact: true }).inputValue()
  expect(look).not.toContain('grey')

  const other = await browser.newContext()
  const visitor = await other.newPage()
  await visitor.goto('/')
  await button(visitor, 'Share').click()
  await dialog(visitor).getByRole('textbox', { name: 'Look to import' }).fill(look)
  await button(visitor, 'Import look').click()
  await expect(lookName(visitor)).toHaveText('Shared look')

  await visitor.goto(`/#look=${Buffer.from(look).toString('base64url')}`)
  await expect(lookName(visitor)).toHaveText('Shared look')
  expect(new URL(visitor.url()).hash).toBe('')
  await visitor.goto('/#look=broken')
  await expect(visitor.getByText('This share link could not be read.', { exact: false })).toBeVisible()
  await other.close()
})

test('opens a saved project as it was', async ({ page }) => {
  await open(page, 'Braille cyan')
  const drawn = await pixels(page)
  await button(page, 'Main menu').click()
  const [saved] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('menuitem', { name: 'Save project' }).click(),
  ])
  const file = { name: saved.suggestedFilename(), bytes: await readFile(await saved.path()) }
  expect(file.name).toBe('grey-studio.portraitator')

  await page.goto('/')
  await page.getByLabel('Photo file').setInputFiles({ name: file.name, mimeType: 'application/json', buffer: file.bytes })
  await expect(lookName(page)).toHaveText('Saved project')
  await expect.poll(() => pixels(page)).toBe(drawn)
})
