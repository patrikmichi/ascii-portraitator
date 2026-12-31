/** Merge and mask nodes in Flow, and the merged picture in Studio. */
import { readFile } from 'node:fs/promises'
import AxeBuilder from '@axe-core/playwright'
import { expect as baseExpect, test, type Locator, type Page } from '@playwright/test'

// Software WebGL draws slowly, and the gallery draws beside the previews.
const expect = baseExpect.configure({ timeout: 60_000 })

test.beforeEach(({ page }) =>
  page.addInitScript(() => {
    if (!localStorage.getItem('portraitator-cutout')) localStorage.setItem('portraitator-cutout', 'off')
  }),
)

const button = (page: Page | Locator, name: string) => page.getByRole('button', { name, exact: true })
const node = (page: Page, name: string) => page.locator(`.react-flow__node[aria-label="${name}"]`)
const preview = (card: Locator, name: string) => card.getByRole('img', { name: `Preview, ${name}` })
const pixels = (canvas: Locator) => canvas.evaluate((element: HTMLCanvasElement) => element.toDataURL())
const artwork = (page: Page) => page.getByTestId('artwork')
const still = (page: Page) => expect(page.locator('[data-testid="preview"][aria-busy="true"]')).toHaveCount(0)

async function showSaved(page: Page) {
  await page.getByRole('button', { name: /^Which looks/ }).click()
  await page.getByRole('menuitemradio', { name: 'Saved', exact: true }).click()
  await expect(page.getByRole('menu')).toHaveCount(0)
}

async function openSample(page: Page) {
  await page.goto('/')
  await expect(artwork(page)).toBeVisible()
  await expect(artwork(page)).toHaveAttribute('aria-busy', 'false')
  await button(page, 'Close').click()
}

async function pick(page: Page, ...items: string[]) {
  for (const [i, name] of items.entries()) {
    const item = page.getByRole('menuitem', { name, exact: true })
    if (i < items.length - 1) await item.hover()
    else await item.click()
  }
}

async function add(page: Page, ...items: string[]) {
  await button(page, 'Add node').click()
  await pick(page, ...items)
}

/** Flow with two branches. */
async function twoBranches(page: Page) {
  await openSample(page)
  await button(page, 'Flow').click()
  await expect(node(page, 'Output, branch 1')).toBeVisible()
  await add(page, 'New branch', 'Print', 'Halftone dots')
  await expect(node(page, 'Output, branch 2')).toBeVisible()
  await still(page)
}

async function merge(page: Page) {
  await add(page, 'Merge branch 2 with', 'Branch 1')
  await expect(node(page, 'Merge 1')).toBeVisible()
  await still(page)
  await button(page, 'Fit').click()
}

async function drag(page: Page, from: Locator, to: Locator) {
  const middle = async (handle: Locator) => {
    const box = (await handle.boundingBox())!
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  }
  const [start, end] = [await middle(from), await middle(to)]
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  await page.mouse.move(end.x, end.y, { steps: 8 })
  await page.mouse.up()
}

const output = (card: Locator) => card.locator('.react-flow__handle.source')

test('merges two outputs by dragging, refuses a loop with its reason, and undoes in one step', async ({ page }) => {
  await twoBranches(page)
  await button(page, 'Fit').click()
  await drag(page, output(node(page, 'Output, branch 1')), node(page, 'Output, branch 2').locator('.react-flow__handle.target'))
  await expect(node(page, 'Merge 1')).toBeVisible()
  const result = node(page, 'Output, merge 1')
  await expect(preview(result, 'Merge 1')).toBeVisible()
  await still(page)
  await button(page, 'Fit').click()

  // The picture of a merge into its own input.
  await drag(page, output(result), node(page, 'Merge 1').locator('[data-handleid="first"]'))
  await expect(page.getByText('A merge cannot take in its own picture.')).toBeVisible()

  await button(page, 'Undo').click()
  await expect(node(page, 'Merge 1')).toHaveCount(0)
  await button(page, 'Redo').click()
  await expect(node(page, 'Merge 1')).toBeVisible()
})

test('mixes by the blend, the order and the mask, and each change is one step', async ({ page }) => {
  await twoBranches(page)
  await merge(page)
  const card = node(page, 'Merge 1')
  const result = preview(node(page, 'Output, merge 1'), 'Merge 1')
  const changed = async (act: () => Promise<unknown>) => {
    const before = await pixels(result)
    await act()
    await still(page)
    await expect.poll(() => pixels(result)).not.toBe(before)
    return before
  }
  const before = await changed(() => button(card, 'Swap').click())
  await button(page, 'Undo').click()
  await expect.poll(() => pixels(result)).toBe(before)
  await changed(async () => {
    await card.getByRole('combobox', { name: 'Blend' }).click()
    await page.getByRole('option', { name: 'Difference', exact: true }).click()
  })
  await changed(async () => {
    await card.getByRole('textbox', { name: 'Opacity value' }).fill('40')
    await card.getByRole('textbox', { name: 'Opacity value' }).press('Enter')
  })
  // Without a cutout a person mask covers everything, so the picture stays as it was.
  await button(card, 'Add mask').click()
  const mask = node(page, 'Mask, merge 1')
  await expect(mask).toContainText('The photo is not cut out, so this mask covers everything')
  await changed(() => mask.getByRole('switch', { name: 'Invert' }).click())
  await expect(mask).toContainText('covers nothing')
  await changed(async () => {
    await mask.getByRole('combobox', { name: 'Shows the top input on' }).click()
    await page.getByRole('option', { name: 'Gradient', exact: true }).click()
  })
  await expect(mask).not.toContainText('not cut out')
})

test('paints a mask by pointer and by keys, one step each', async ({ page }) => {
  await twoBranches(page)
  await merge(page)
  await button(node(page, 'Merge 1'), 'Add mask').click()
  const mask = node(page, 'Mask, merge 1')
  await mask.getByRole('combobox', { name: 'Shows the top input on' }).click()
  await page.getByRole('option', { name: 'Painted shape', exact: true }).click()
  await still(page)
  await button(page, 'Fit').click()
  const result = preview(node(page, 'Output, merge 1'), 'Merge 1')
  const bare = await pixels(result)

  const painter = mask.getByTestId('painter')
  const box = (await painter.boundingBox())!
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.3)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.6, { steps: 6 })
  await page.mouse.up()
  await expect.poll(() => pixels(result)).not.toBe(bare)
  await expect(mask.locator('polyline')).toHaveCount(1)

  await mask.getByRole('application').focus()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Space')
  await expect(mask.locator('polyline')).toHaveCount(2)
  await button(page, 'Undo').click()
  await expect(mask.locator('polyline')).toHaveCount(1)
  await button(mask, 'Clear shape').click()
  await expect(mask.locator('polyline')).toHaveCount(0)
})

test('is added, set and removed by keyboard alone', async ({ page }) => {
  await twoBranches(page)
  await button(page, 'Add node').focus()
  await page.keyboard.press('Enter')
  await page.getByRole('menuitem', { name: 'Merge branch 2 with' }).focus()
  await page.keyboard.press('ArrowRight')
  await page.getByRole('menuitem', { name: 'Branch 1', exact: true }).focus()
  await page.keyboard.press('Enter')
  const card = node(page, 'Merge 1')
  await expect(card).toBeVisible()
  await button(card, 'Merge menu, Merge 1').focus()
  await page.keyboard.press('Enter')
  await page.getByRole('menuitem', { name: 'Add mask', exact: true }).focus()
  await page.keyboard.press('Enter')
  await expect(node(page, 'Mask, merge 1')).toBeVisible()
  await button(card, 'Merge menu, Merge 1').focus()
  await page.keyboard.press('Enter')
  await page.getByRole('menuitem', { name: 'Add effect' }).focus()
  await page.keyboard.press('ArrowRight')
  await page.getByRole('menuitem', { name: 'Grain', exact: true }).focus()
  await page.keyboard.press('Enter')
  const effect = node(page, 'Effect Grain, merge 1')
  await expect(effect).toBeFocused()
  await page.keyboard.press('Delete')
  await expect(effect).toHaveCount(0)
  await node(page, 'Mask, merge 1').focus()
  await page.keyboard.press('Delete')
  await expect(node(page, 'Mask, merge 1')).toHaveCount(0)
  await card.focus()
  await page.keyboard.press('Delete')
  await expect(card).toHaveCount(0)
  await expect(node(page, 'Output, branch 2')).toBeVisible()
})

test('is shown finished in Studio with a choice of side, and survives a reload', async ({ page }) => {
  await twoBranches(page)
  await merge(page)
  const card = node(page, 'Merge 1')
  await card.getByRole('combobox', { name: 'Blend' }).click()
  await page.getByRole('option', { name: 'Difference', exact: true }).click()
  await still(page)
  await button(page, 'Studio').click()
  await expect(artwork(page)).toHaveAttribute('aria-busy', 'false')
  const merged = await pixels(artwork(page))
  const sides = page.getByRole('group', { name: 'Merged picture. Settings of' })
  await expect(button(sides, 'Branch 2')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('combobox', { name: 'Style', exact: true })).toContainText('Halftone dots')
  await button(sides, 'Branch 1').click()
  await expect(page.getByRole('combobox', { name: 'Style', exact: true })).toContainText('ASCII')
  // The same picture, whichever side is edited.
  await expect(artwork(page)).toHaveAttribute('aria-busy', 'false')
  expect(await pixels(artwork(page))).toBe(merged)

  // The kept work is stored a moment after the change.
  await page.waitForTimeout(1500)
  await page.reload()
  await expect(artwork(page)).toHaveAttribute('aria-busy', 'false')
  await expect(sides).toBeVisible()
  await expect.poll(() => pixels(artwork(page))).toBe(merged)
})

test('exports the merged picture, and each side alone', async ({ page }) => {
  await twoBranches(page)
  await merge(page)
  // The side below the other, of which the merged picture shows nothing.
  await button(node(page, 'Output, branch 2'), 'Export').click()
  const dialog = page.getByRole('dialog')
  const download = async () => {
    const [file] = await Promise.all([page.waitForEvent('download'), button(dialog, 'Download').click()])
    return { name: file.suggestedFilename(), data: await readFile(await file.path()) }
  }
  const side = await download()
  expect(side.name).toMatch(/-halftone\.png$/)
  await button(dialog, 'Close').first().click()
  await button(node(page, 'Output, merge 1'), 'Export').click()
  // Both branches go into the merge, which leaves one finished picture to export.
  await expect(button(dialog, 'All outputs')).toHaveCount(0)
  const merged = await download()
  expect(merged.name).toMatch(/-merged\.png$/)
  expect(merged.data.equals(side.data)).toBe(false)
  await dialog.getByRole('button', { name: 'Text', exact: true }).click()
  await expect(dialog).toContainText('Text holds one layer of one side')
  await dialog.getByRole('button', { name: 'SVG', exact: true }).click()
  await expect(dialog).toContainText('has no SVG form and is left out')
})

test('has no serious accessibility problem in either theme', async ({ page }) => {
  // Colors that are still changing with the theme would be judged half-drawn.
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await twoBranches(page)
  await merge(page)
  await button(node(page, 'Merge 1'), 'Add mask').click()
  await node(page, 'Mask, merge 1').getByRole('combobox', { name: 'Shows the top input on' }).click()
  await page.getByRole('option', { name: 'Painted shape', exact: true }).click()
  await still(page)
  const problems = async () =>
    (await new AxeBuilder({ page }).analyze()).violations
      .filter(({ impact }) => impact === 'serious' || impact === 'critical')
      .map(({ id, nodes }) => `${id}: ${nodes.map((each) => each.target.join(' ')).join(', ')}`)
  const theme = page.getByRole('button', { name: /^Switch to (light|dark) theme$/ })
  for (let i = 0; i < 2; i++) {
    expect(await problems()).toEqual([])
    await button(page, 'Studio').click()
    await expect(artwork(page)).toHaveAttribute('aria-busy', 'false')
    expect(await problems()).toEqual([])
    await button(page, 'Flow').click()
    await still(page)
    await theme.click()
  }
})

test('tells the renderer to let go of what a deleted merge held', async ({ page }) => {
  // The nodes named in each picture asked of the drawing worker.
  await page.addInitScript(() => {
    const post = Worker.prototype.postMessage as (message: unknown, transfer?: Transferable[]) => void
    const kept: string[] = []
    Object.assign(window, { kept })
    Worker.prototype.postMessage = function (this: Worker, message: { type?: string; options?: { sides?: { owner: string; nodes: string[] } } }, transfer?: Transferable[]) {
      const sides = message?.type === 'draw' ? message.options?.sides : undefined
      if (sides) kept.push(`${sides.owner}:${sides.nodes.join()}`)
      post.call(this, message, transfer)
    } as never
  })
  await twoBranches(page)
  await merge(page)
  const last = () => page.evaluate(() => (window as unknown as { kept: string[] }).kept.at(-1))
  expect(await last()).toMatch(/^flow:.+/)
  await node(page, 'Merge 1').focus()
  await page.keyboard.press('Delete')
  await expect.poll(last).toBe('flow:')
})

test('a new mask has its line to the merge at once, and the keyboard goes on from the mask', async ({ page }) => {
  const complaints: string[] = []
  page.on('console', (message) => {
    if (/error008|Couldn't create edge/i.test(message.text())) complaints.push(message.text())
  })
  await twoBranches(page)
  await merge(page)
  await button(node(page, 'Merge 1'), 'Add mask').press('Enter')
  const mask = node(page, 'Mask, merge 1')
  const line = page.locator('.react-flow__edge[data-id="3:mask>3:merge"] path').first()
  await expect(mask).toBeFocused()
  // What the canvas says when it cannot draw a line, which it does as it draws the node.
  expect(complaints).toEqual([])
  await expect(line).toBeVisible()

  // The same from the menu of the merge.
  await page.keyboard.press('Delete')
  await expect(mask).toHaveCount(0)
  await node(page, 'Merge 1').getByRole('button', { name: /menu/i }).click()
  await page.getByRole('menuitem', { name: 'Add mask' }).click()
  await expect(mask).toBeFocused()
  await expect(line).toBeVisible()
  expect(complaints).toEqual([])
})

test('a merge that takes the number of a deleted one is not put where that one was', async ({ page }) => {
  await twoBranches(page)
  await merge(page)
  const result = node(page, 'Output, merge 1')
  const place = () => result.evaluate((element: HTMLElement) => element.style.transform)
  const laidOut = await place()
  const box = (await result.boundingBox())!
  await page.mouse.move(box.x + 20, box.y + 10)
  await page.mouse.down()
  await page.mouse.move(box.x + 20, box.y + 130, { steps: 8 })
  await page.mouse.up()
  await expect.poll(place).not.toBe(laidOut)
  await node(page, 'Merge 1').focus()
  await page.keyboard.press('Delete')
  await expect(node(page, 'Merge 1')).toHaveCount(0)
  await merge(page)
  await expect.poll(place).toBe(laidOut)
})

test('tells what every output loses in the chosen format, not the current one alone', async ({ page }) => {
  await twoBranches(page)
  await merge(page)
  await add(page, 'New branch', 'Characters', 'ASCII')
  await expect(node(page, 'Output, branch 3')).toBeVisible()
  await still(page)
  await button(page, 'Fit').click()
  await button(node(page, 'Output, branch 3'), 'Export').click()
  const dialog = page.getByRole('dialog')
  await button(dialog, 'All outputs').click()
  await dialog.getByRole('button', { name: 'SVG', exact: true }).click()
  await expect(dialog).toContainText(/Output \d: Side \d \(Halftone[^)]*\) has no SVG form and is left out\./)
  await dialog.getByRole('button', { name: 'Text', exact: true }).click()
  await expect(dialog).toContainText('Text holds one layer of one side')
})

test('a saved merged look asks for a picture any side needs, and tells that JPG fills what is transparent', async ({ page }) => {
  await page.addInitScript(() => {
    const look = (id: string, backdrop: string) => ({ id, type: 'look', style: { id: 'ascii' }, backdrop })
    const recipe = { version: 2, nodes: [look('a', 'transparent'), look('b', 'picture'), { id: 'm', type: 'merge', inputs: ['a', 'b'], mask: { source: 'person' } }] }
    const opaque = { ...recipe, nodes: [look('a', 'palette'), look('b', 'transparent'), recipe.nodes[2]] }
    const saved = [{ id: 'x', name: 'Two sides', recipe }, { id: 'y', name: 'Opaque below', recipe: opaque }]
    localStorage.setItem('portraitator-merged-presets', JSON.stringify(saved))
  })
  await openSample(page)
  await showSaved(page)
  await page.getByRole('radio', { name: 'Two sides' }).click()
  await expect(page.getByText('This look uses a background picture of your own.')).toBeVisible()
  await button(page, 'Export').click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'JPG', exact: true }).click()
  await expect(dialog).toContainText("JPG has no transparency, so the transparent background is filled with the first side's background color.")
  await expect(dialog).toContainText('The photo is not cut out, so the person mask covers everything')
  // An opaque picture below leaves nothing to fill, whatever is laid over it.
  await button(dialog, 'Close').first().click()
  await page.getByRole('radio', { name: 'Opaque below' }).click()
  await button(page, 'Export').click()
  await dialog.getByRole('button', { name: 'JPG', exact: true }).click()
  await expect(dialog).toContainText('the person mask covers everything')
  await expect(dialog).not.toContainText('JPG has no transparency')
})

/** Two merged looks to choose from, one with more texts than a picture takes and one with none. */
async function saveLettered(page: Page) {
  await page.addInitScript(() => {
    const texts = ['One', 'Two', 'Three'].map((content) => ({ content, x: 0.5, y: 0.5 }))
    const look = (id: string, own: object = {}) => ({ id, type: 'look', style: { id: 'ascii' }, ...own })
    const of = (own: object) => ({ version: 2, nodes: [look('a', own), look('b', own), { id: 'm', type: 'merge', inputs: ['a', 'b'] }] })
    const saved = [{ id: 'x', name: 'Lettered', recipe: of({ texts }) }, { id: 'y', name: 'Bare', recipe: of({}) }]
    localStorage.setItem('portraitator-merged-presets', JSON.stringify(saved))
  })
}

test('a merged look that cannot take all the texts says how many it left out, and Undo brings them back', async ({ page }) => {
  await saveLettered(page)
  await openSample(page)
  await showSaved(page)
  await page.getByRole('radio', { name: 'Lettered' }).click()
  await page.getByRole('radio', { name: 'Bare' }).click()
  const told = page.getByText('Left out 2 texts')
  await expect(told).toBeVisible()
  await page.getByRole('button', { name: 'Undo', exact: true }).last().click()
  await expect(page.getByRole('radio', { name: 'Lettered' })).toBeChecked()
})

test('says what a merged look left out right after a text was deleted, whose own message it replaces', async ({ page }) => {
  await saveLettered(page)
  await openSample(page)
  await showSaved(page)
  await page.getByRole('radio', { name: 'Lettered' }).click()
  const frames = page.locator('[data-text]')
  await expect(frames).toHaveCount(3)
  await frames.last().focus()
  await page.keyboard.press('Backspace')
  await expect(page.getByText('Deleted text')).toBeVisible()
  await page.getByRole('radio', { name: 'Bare' }).click()
  const told = page.getByText('Left out 1 text', { exact: true })
  await expect(told).toBeVisible()
  // A message taken back at once would still be fading out here.
  await page.waitForTimeout(1000)
  await expect(told).toBeVisible()
  await page.getByRole('button', { name: 'Undo', exact: true }).last().click()
  await expect(page.getByRole('radio', { name: 'Lettered' })).toBeChecked()
  await expect(frames).toHaveCount(2)
})
