/** A canvas that holds more than Studio says, shared by a link: drawn, set, kept and saved. */
import { readFile } from 'node:fs/promises'
import { expect as baseExpect, test, type Page } from '@playwright/test'

// Software WebGL draws slowly.
const expect = baseExpect.configure({ timeout: 60_000 })

test.beforeEach(({ page }) =>
  page.addInitScript(() => {
    if (!localStorage.getItem('portraitator-cutout')) localStorage.setItem('portraitator-cutout', 'off')
  }),
)

/** A style over the picture of another, which no recipe says. */
const graph = {
  version: 3,
  nodes: [
    { id: 'photo', type: 'photo' },
    { id: 'under', type: 'style', input: 'photo', style: { id: 'halftone' } },
    { id: 'over', type: 'style', input: 'under', style: { id: 'ascii' } },
  ],
  output: 'over',
}
const link = `/#look=${Buffer.from(JSON.stringify(graph)).toString('base64url')}`

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const artwork = (page: Page) => page.getByTestId('artwork')
const pixels = (page: Page) => artwork(page).evaluate((element) => (element as HTMLElement).querySelector('canvas')?.toDataURL() ?? (element as HTMLCanvasElement).toDataURL())
/** The styles of the shown picture, one of which Studio's settings belong to. */
const side = (page: Page) => page.getByRole('group', { name: 'Several styles. Settings of' }).getByRole('button', { pressed: true })

async function drawn(page: Page) {
  await expect(artwork(page)).toBeVisible()
  await expect(artwork(page)).toHaveAttribute('aria-busy', 'false')
}

test('draws a shared canvas, sets its chosen style, keeps it and saves it', async ({ page }) => {
  await page.goto('/')
  await drawn(page)
  await button(page, 'Close').click()
  const before = await pixels(page)

  await page.goto(link)
  await expect(side(page)).toHaveText('Halftone dots')
  await drawn(page)
  await expect.poll(() => pixels(page)).not.toBe(before)

  // A setting is written into the chosen style's node, and undo takes it back.
  const opacity = page.getByRole('textbox', { name: 'Style opacity value' })
  const own = await opacity.inputValue()
  const shown = await pixels(page)
  await opacity.fill('40')
  await opacity.press('Enter')
  await expect.poll(() => pixels(page)).not.toBe(shown)
  await button(page, 'Undo').click()
  await expect(opacity).toHaveValue(own)
  await button(page, 'Redo').click()
  await expect(opacity).toHaveValue('40')

  await button(page, 'Flow').click()
  await expect(page.locator('.react-flow__node').filter({ hasText: 'Style' })).toHaveCount(2)
  await button(page, 'Studio').click()

  await page.reload()
  await expect(side(page)).toHaveText('Halftone dots')
  await drawn(page)

  await button(page, 'Main menu').click()
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('menuitem', { name: 'Save project' }).click()])
  const project = JSON.parse(await readFile(await file.path(), 'utf8'))
  expect(project.version).toBe(5)
  expect(project.canvas.graph.nodes.map((node: { id: string }) => node.id)).toEqual(['photo', 'under', 'over'])

})

test('a canvas whose output gives nothing says what is missing and refuses an export, and is still kept and saved', async ({ page }) => {
  await page.goto(link)
  await drawn(page)
  const save = async () => {
    await button(page, 'Main menu').click()
    const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('menuitem', { name: 'Save project' }).click()])
    return JSON.parse(await readFile(await file.path(), 'utf8'))
  }
  const project = await save()
  delete project.canvas.graph.nodes[2].input
  await page.getByLabel('Project file').setInputFiles({
    name: 'unwired.portraitator',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(project)),
  })
  const reason = 'The style node needs a picture: wire one into it.'
  const empty = page.getByRole('status').filter({ hasText: 'Nothing to draw yet' })
  await expect(empty).toContainText(reason)
  await button(page, 'Export').click()
  await expect(page.locator('[data-sonner-toast][data-type=error]')).toContainText(reason)
  await expect(page.getByRole('dialog')).toHaveCount(0)

  const { canvas } = await save()
  expect(canvas.graph).toEqual(project.canvas.graph)
  await page.reload()
  await expect(empty).toContainText(reason)
  expect((await save()).canvas).toEqual(canvas)
})

test('a look picked on a canvas with no style to take it is refused with the reason', async ({ page }) => {
  await page.goto(link)
  await drawn(page)
  await button(page, 'Main menu').click()
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('menuitem', { name: 'Save project' }).click()])
  const project = JSON.parse(await readFile(await file.path(), 'utf8'))
  project.canvas = { graph: { version: 3, nodes: [{ id: 'out', type: 'export' }], output: 'out' }, positions: {} }
  await page.getByLabel('Project file').setInputFiles({ name: 'bare.portraitator', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(project)) })
  const reason = 'The export node needs a picture: wire one into it.'
  await expect(page.getByRole('status').filter({ hasText: 'Nothing to draw yet' })).toContainText(reason)
  await button(page, 'Shuffle').click()
  await expect(page.locator('[data-sonner-toast][data-type=error]')).toContainText(reason)
  await expect(button(page, 'Undo')).toBeDisabled()
})
