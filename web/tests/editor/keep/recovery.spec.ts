import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { expect as baseExpect, test, type Page } from '@playwright/test'

// Software WebGL draws slowly, and the gallery draws beside the preview.
const expect = baseExpect.configure({ timeout: 60_000 })

const artwork = (page: Page) => page.getByTestId('artwork')
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const detail = (page: Page) => page.getByRole('textbox', { name: 'Detail value' })
const screen = (page: Page) => page.getByRole('main').filter({ has: page.getByRole('button', { name: 'Start again' }) })

async function settled(page: Page) {
  await expect(artwork(page)).toBeVisible()
  await expect(artwork(page)).toHaveAttribute('aria-busy', 'false')
}

/** While `broken` is set, the interface fails as soon as it draws with a picture on the stage. */
const breakable = (page: Page) =>
  page.addInitScript(() => {
    const match = window.matchMedia.bind(window)
    window.matchMedia = (query) => {
      if (localStorage.getItem('broken') && document.querySelector('[data-testid="artwork"]')) throw new Error('Forced failure')
      return match(query)
    }
  })

const breaks = (page: Page, on: boolean) =>
  page.evaluate((on) => (on ? localStorage.setItem('broken', '1') : localStorage.removeItem('broken')), on)

/** The editor with a photo of the user's and a setting of theirs, both kept. */
async function withWork(page: Page) {
  await breakable(page)
  await page.addInitScript(() => localStorage.setItem('portraitator-cutout', 'off'))
  await page.goto('/')
  await settled(page)
  await page.getByLabel('Photo file').setInputFiles(fileURLToPath(new URL('../../../public/samples/studio-suit.jpg', import.meta.url)))
  await expect(page.getByRole('group', { name: 'Canvas, studio-suit.jpg' })).toBeVisible()
  await settled(page)
  await detail(page).fill('90')
  await detail(page).press('Enter')
  await settled(page)
  await page.waitForTimeout(500)
}

async function saved(page: Page) {
  const [file] = await Promise.all([page.waitForEvent('download'), button(page, 'Save it as a file').click()])
  expect(file.suggestedFilename()).toBe('studio-suit.portraitator')
  return JSON.parse(await readFile(await file.path(), 'utf8')) as { recipe: { style: { params: { columns: number } } }; photo: string }
}

test('shows a screen after an interface error that brings the work back', async ({ page }) => {
  await withWork(page)
  await breaks(page, true)
  await button(page, 'Shuffle').click()
  await expect(screen(page)).toContainText('Your work is kept on this device.')
  await breaks(page, false)
  await button(page, 'Bring my work back').click()
  await expect(page.getByRole('group', { name: 'Canvas, studio-suit.jpg' })).toBeVisible()
  await settled(page)
})

test('does not loop when the kept work breaks the interface, and saves it as a file', async ({ page }) => {
  await withWork(page)
  await breaks(page, true)
  await page.reload()
  await expect(screen(page)).toContainText('Something went wrong')
  await button(page, 'Bring my work back').click()
  await expect(screen(page)).toContainText('Something went wrong')
  await button(page, 'Bring my work back').click()
  await expect(screen(page)).toContainText('failed twice')
  // Nor does a reload try it again.
  await page.reload()
  await expect(screen(page)).toContainText('failed twice')
  await expect(artwork(page)).toHaveCount(0)

  const project = await saved(page)
  expect(project.recipe.style.params.columns).toBe(90)
  expect(project.photo).toMatch(/^data:image\/png;base64,/)

  await button(page, 'Start again').click()
  await expect(page.getByRole('alertdialog')).toContainText('deleted for good')
  await button(page, 'Cancel').click()
  await breaks(page, false)
  await button(page, 'Start again').click()
  await button(page, 'Remove and start again').click()
  await expect(page.getByRole('group', { name: 'Canvas, Back light' })).toBeVisible()
  await settled(page)
  await expect(detail(page)).not.toHaveValue('90')
})

test('tries the work once more when asked to', async ({ page }) => {
  await withWork(page)
  // As after two tabs that went down while the work came back.
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('set')) localStorage.setItem('portraitator-restore', '2')
    sessionStorage.setItem('set', '1')
  })
  await page.reload()
  await expect(screen(page)).toContainText('failed twice')
  await button(page, 'Try once more').click()
  await expect(page.getByRole('group', { name: 'Canvas, studio-suit.jpg' })).toBeVisible()
  await settled(page)
  await expect(detail(page)).toHaveValue('90')
})

test('counts no failure against work the editor held up with', async ({ page }) => {
  await withWork(page)
  const count = () => page.evaluate(() => localStorage.getItem('portraitator-restore'))
  for (let i = 0; i < 3; i++) {
    await page.reload()
    await settled(page)
  }
  await expect.poll(count, { timeout: 15_000 }).toBeNull()
})

test("says whose work is kept on the screen of a tab that is not keeping its own", async ({ page, context }) => {
  await withWork(page)
  const other = await context.newPage()
  await breakable(other)
  await other.goto('/')
  await settled(other)
  await breaks(other, true)
  await button(other, 'Shuffle').click()
  await expect(screen(other)).toContainText('that of another tab')
  await button(other, 'Start again').click()
  await expect(other.getByRole('alertdialog')).toContainText('Another tab is keeping its work')
})
