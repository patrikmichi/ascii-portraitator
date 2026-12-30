import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import AxeBuilder from '@axe-core/playwright'
import { expect as baseExpect, test, type Browser, type Locator, type Page } from '@playwright/test'

// Software WebGL draws slowly, and the gallery draws beside the previews.
const expect = baseExpect.configure({ timeout: 60_000 })

test.beforeEach(({ page }) =>
  page.addInitScript(() => {
    if (!localStorage.getItem('portraitator-cutout')) localStorage.setItem('portraitator-cutout', 'off')
  }),
)

const button = (page: Page | Locator, name: string) => page.getByRole('button', { name, exact: true })
const graph = (page: Page) => page.getByRole('group', { name: 'Flow', exact: true })
const node = (page: Page, name: string) => page.locator(`.react-flow__node[aria-label="${name}"]`)
const nodes = (page: Page) => page.locator('.react-flow__node')
const names = (page: Page) => nodes(page).evaluateAll((all) => all.map((each) => each.getAttribute('aria-label')))
const preview = (page: Page, branch: number) => page.getByRole('img', { name: `Preview, Branch ${branch}` })
const pixels = (canvas: Locator) => canvas.evaluate((element: HTMLCanvasElement) => element.toDataURL())
const value = (page: Page | Locator, label: string) => page.getByRole('textbox', { name: `${label} value` })

async function openSample(page: Page) {
  await page.goto('/')
  await expect(page.getByTestId('artwork')).toBeVisible()
  await expect(page.getByTestId('artwork')).toHaveAttribute('aria-busy', 'false')
  await button(page, 'Close').click()
}

async function openFlow(page: Page) {
  await openSample(page)
  await button(page, 'Flow').click()
  await expect(node(page, 'Output, branch 1')).toBeVisible()
  await expect(preview(page, 1)).toBeVisible()
}

/** Chooses through Add node, or an open menu, one item after another. */
async function pick(page: Page, ...items: (string | RegExp)[]) {
  for (const [i, name] of items.entries()) {
    const item = page.getByRole('menuitem', { name, ...(typeof name === 'string' && { exact: true }) })
    if (i < items.length - 1) await item.hover()
    else await item.click()
  }
}

async function add(page: Page, ...items: (string | RegExp)[]) {
  await button(page, 'Add node').click()
  await pick(page, ...items)
}

async function addBranch(page: Page) {
  await add(page, 'New branch', 'Print', 'Halftone dots')
  await expect(node(page, 'Output, branch 2')).toBeVisible()
  await expect(preview(page, 2)).toBeVisible()
}

/** Opens the project in Flow in a browser that keeps nothing of the work it was saved from. */
async function openElsewhere(browser: Browser, buffer: Buffer) {
  const page = await (await browser.newContext()).newPage()
  await openFlow(page)
  await page.getByLabel('Project file').setInputFiles({ name: 'kept.portraitator', mimeType: 'application/json', buffer })
  return page
}

async function exported(page: Page) {
  const [file] = await Promise.all([page.waitForEvent('download'), button(page.getByRole('dialog'), 'Download').click()])
  return { name: file.suggestedFilename(), data: await readFile(await file.path()) }
}

async function seriousProblems(page: Page) {
  const { violations } = await new AxeBuilder({ page }).analyze()
  return violations
    .filter(({ impact }) => impact === 'serious' || impact === 'critical')
    .map(({ id, nodes }) => `${id}: ${nodes.map((each) => each.target.join(' ')).join(', ')}`)
}

test('loads the graph library only once Flow is opened', async ({ page }) => {
  const library: string[] = []
  // The development server serves the library under its name, and a build in the view's own file.
  page.on('request', (request) => /xyflow|FlowView/.test(request.url()) && library.push(request.url()))
  await openSample(page)
  await page.getByRole('tab', { name: /^Effects/ }).click()
  expect(library).toEqual([])
  await button(page, 'Flow').click()
  await expect(node(page, 'Photo')).toBeVisible()
  expect(library.length).toBeGreaterThan(0)
})

test('keeps the work when the graph cannot be fetched, and offers another try', async ({ page }) => {
  await openSample(page)
  await value(page, 'Detail').fill('90')
  await value(page, 'Detail').press('Enter')
  await page.route(/FlowView/, (route) => route.abort())
  await button(page, 'Flow').click()
  await expect(page.getByRole('alert')).toContainText('Flow could not be shown.')
  await button(page, 'Back to Studio').click()
  await expect(value(page, 'Detail')).toHaveValue('90')

  await button(page, 'Flow').click()
  await expect(page.getByRole('alert')).toBeVisible()
  await page.unroute(/FlowView/)
  await button(page, 'Try again').click()
  await expect(node(page, 'Output, branch 1')).toBeVisible()
})

test('shows a change of one mode in the other, and undoes across both', async ({ page }) => {
  await openSample(page)
  await value(page, 'Detail').fill('90')
  await value(page, 'Detail').press('Enter')
  await button(page, 'Flow').click()
  const style = node(page, 'Style ASCII, branch 1')
  await expect(value(style, 'Detail')).toHaveValue('90')
  await value(style, 'Detail').fill('70')
  await value(style, 'Detail').press('Enter')
  await button(page, 'Studio').click()
  await expect(value(page, 'Detail')).toHaveValue('70')
  await button(page, 'Undo').click()
  await expect(value(page, 'Detail')).toHaveValue('90')
  await button(page, 'Flow').click()
  await expect(value(style, 'Detail')).toHaveValue('90')
  await button(page, 'Redo').click()
  await expect(value(style, 'Detail')).toHaveValue('70')
})

test('shows each branch its own output, and exports it as Studio does', async ({ page }) => {
  await openFlow(page)
  await addBranch(page)
  expect(await pixels(preview(page, 1))).not.toBe(await pixels(preview(page, 2)))

  const single: Buffer[] = []
  for (const branch of [1, 2]) {
    await button(node(page, `Output, branch ${branch}`), 'Export').click()
    const file = await exported(page)
    await page.keyboard.press('Escape')
    await button(page, 'Studio').click()
    // Studio shows the branch that was chosen last.
    await expect(page.getByRole('combobox', { name: 'Style', exact: true })).toHaveText(branch === 1 ? 'ASCII' : 'Halftone dots')
    await expect(page.getByTestId('artwork')).toHaveAttribute('aria-busy', 'false')
    await button(page, 'Export').click()
    const studio = await exported(page)
    await page.keyboard.press('Escape')
    expect(file.name).toBe(studio.name)
    expect(file.data.equals(studio.data)).toBe(true)
    single.push(file.data)
    await button(page, 'Flow').click()
  }
  expect(single[0]!.equals(single[1]!)).toBe(false)

  await button(graph(page).locator('..'), 'Export').last().click()
  const dialog = page.getByRole('dialog')
  await button(dialog, 'All branches').click()
  const files: { name: string; data: Buffer }[] = []
  page.on('download', async (file) => files.push({ name: file.suggestedFilename(), data: await readFile(await file.path()) }))
  await button(dialog, 'Download').click()
  await expect.poll(() => files.length).toBe(2)
  expect(files.map(({ name }) => name)).toEqual([expect.stringMatching(/-ascii-1\.png$/), expect.stringMatching(/-halftone-2\.png$/)])
  files.forEach(({ data }, i) => expect(data.equals(single[i]!)).toBe(true))
})

test('exports each branch with its own background, and says how many downloads it started', async ({ page }) => {
  // Backgrounds are set behind a cutout, which the sample brings.
  await page.addInitScript(() => localStorage.setItem('portraitator-cutout', 'on'))
  await openFlow(page)
  await addBranch(page)
  // The second branch has no background, and the first, which is open, has one.
  const second = node(page, 'Style Halftone dots, branch 2')
  await second.getByRole('button', { name: /^Background/ }).click()
  await second.getByRole('combobox', { name: 'Mode', exact: true }).click()
  await page.getByRole('option', { name: 'Transparent', exact: true }).click()
  await button(node(page, 'Output, branch 2'), 'Export').click()
  const own = await exported(page)
  await page.keyboard.press('Escape')
  await button(node(page, 'Output, branch 1'), 'Export').click()
  const dialog = page.getByRole('dialog')
  await button(dialog, 'All branches').click()
  const files: Buffer[] = []
  page.on('download', async (file) => files.push(await readFile(await file.path())))
  await button(dialog, 'Download').click()
  await expect.poll(() => files.length).toBe(2)
  expect(files[1]!.equals(own.data)).toBe(true)
  await expect(page.locator('[data-sonner-toast]').filter({ hasText: 'Started 2 downloads. Allow several downloads if your browser asks.' })).toBeVisible()
})

test('runs an effect dropped anywhere in a branch in the fixed order, and says so', async ({ page }) => {
  await openFlow(page)
  await button(page, 'Effects').click()
  const list = page.getByRole('list', { name: 'Effects' })
  await button(list, 'Grain').dragTo(node(page, 'Style ASCII, branch 1'))
  await expect(node(page, 'Effect Grain, branch 1')).toBeVisible()
  // Vignette comes before grain, wherever it is let go.
  await button(list, 'Vignette').dragTo(node(page, 'Output, branch 1'))
  const vignette = node(page, 'Effect Vignette, branch 1')
  await expect(vignette.getByRole('status')).toHaveText('Effects run in a fixed order.')
  const effects = (await names(page)).filter((name) => name!.startsWith('Effect'))
  expect(effects).toEqual(['Effect Bloom, branch 1', 'Effect Vignette, branch 1', 'Effect Grain, branch 1'])

  await vignette.getByRole('switch', { name: 'Bypass' }).click()
  await expect(vignette.getByRole('switch', { name: 'Bypass' })).toBeChecked()
  await button(page, 'Studio').click()
  await page.getByRole('tab', { name: /^Effects/ }).click()
  await expect(page.getByRole('switch', { name: 'Vignette' })).not.toBeChecked()
  await expect(page.getByRole('switch', { name: 'Grain' })).toBeChecked()
})

test('gives a switched off effect its settings back, however it is switched on again', async ({ page }) => {
  await openFlow(page)
  await add(page, 'Effect in branch 1', 'Grain')
  const grain = node(page, 'Effect Grain, branch 1')
  const set = async () => {
    await value(grain, 'Coarseness').fill('3')
    await value(grain, 'Coarseness').press('Enter')
  }
  await set()
  const own = await value(grain, 'Coarseness').inputValue()
  const bypass = () => grain.getByRole('switch', { name: 'Bypass' }).click()

  // By the switch in Studio.
  await bypass()
  await button(page, 'Studio').click()
  await page.getByRole('tab', { name: /^Effects/ }).click()
  await page.getByRole('switch', { name: 'Grain' }).click()
  await expect(value(page, 'Coarseness')).toHaveValue(own)

  // By choosing it for another effect's node.
  await button(page, 'Flow').click()
  await bypass()
  await add(page, 'Effect in branch 1', 'Vignette')
  const vignette = node(page, 'Effect Vignette, branch 1')
  await vignette.getByRole('combobox', { name: 'Effect', exact: true }).click()
  await page.getByRole('option', { name: 'Grain', exact: true }).click()
  await expect(value(grain, 'Coarseness')).toHaveValue(own)
})

test('leaves the focus on the node whose effect was chosen', async ({ page }) => {
  await openFlow(page)
  await add(page, 'Effect in branch 1', 'Grain')
  const choice = node(page, 'Effect Grain, branch 1').getByRole('combobox', { name: 'Effect', exact: true })
  await choice.focus()
  await page.keyboard.press('Enter')
  await page.getByRole('option', { name: 'Vignette', exact: true }).click()
  await expect(node(page, 'Effect Vignette, branch 1')).toBeFocused()
})

/** Drags from a node's connector to a node, or to a place on the graph. */
async function connect(page: Page, from: Locator, to: Locator | { x: number; y: number }) {
  const start = (await from.locator('.react-flow__handle.source').boundingBox())!
  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2)
  await page.mouse.down()
  let end = to as { x: number; y: number }
  if ('locator' in to) {
    const box = (await to.locator('.react-flow__handle.target').boundingBox())!
    end = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  }
  await page.mouse.move(end.x, end.y, { steps: 8 })
  await page.mouse.up()
}

test('refuses a connection the engine cannot draw, and joins one it can', async ({ page }) => {
  await openFlow(page)
  await addBranch(page)
  await button(page, 'Fit').click()
  const before = await names(page)
  await connect(page, node(page, 'Style Halftone dots, branch 2'), node(page, 'Adjust'))
  await connect(page, node(page, 'Style Halftone dots, branch 2'), node(page, 'Output, branch 2'))
  expect(await names(page)).toEqual(before)

  await connect(page, node(page, 'Style Halftone dots, branch 2'), node(page, 'Output, branch 1'))
  await expect(node(page, 'Combine, branch 1')).toBeVisible()
  await expect(node(page, 'Style Halftone dots, branch 1')).toBeVisible()

  // Let go over nothing, a connector offers what can follow.
  await button(page, 'Fit').click()
  const room = (await graph(page).boundingBox())!
  await connect(page, node(page, 'Style Halftone dots, branch 2'), { x: room.x + room.width / 2, y: room.y + room.height - 140 })
  await pick(page, 'Grain')
  await expect(node(page, 'Effect Grain, branch 2')).toBeVisible()
})

test('takes a dragged look onto a style, and onto the empty graph as a new branch', async ({ page }) => {
  await openFlow(page)
  await page.getByRole('radio', { name: 'Green terminal', exact: true }).dragTo(node(page, 'Style ASCII, branch 1'))
  await expect(page.getByRole('radio', { name: 'Green terminal', exact: true })).toBeChecked()
  const room = (await graph(page).boundingBox())!
  await page.getByRole('radio', { name: 'Braille cyan', exact: true }).dragTo(graph(page), { targetPosition: { x: room.width / 2, y: room.height - 140 } })
  await expect(node(page, 'Output, branch 2')).toBeVisible()
})

test('covers a preview with a spinner while it is drawn, and keeps the height of its card', async ({ page }) => {
  // A graphics processor that takes a while over every frame.
  await page.route(/render\.worker/, async (route) => {
    const response = await route.fetch()
    const slow = `
      const wait = WebGL2RenderingContext.prototype.clientWaitSync
      const since = new WeakMap()
      WebGL2RenderingContext.prototype.clientWaitSync = function (sync, ...rest) {
        if (!since.has(sync)) since.set(sync, performance.now())
        return performance.now() - since.get(sync) < 600 ? this.TIMEOUT_EXPIRED : wait.call(this, sync, ...rest)
      }`
    await route.fulfill({ response, body: `${slow}\n${await response.text()}` })
  })
  await openSample(page)
  // Notes every height the card has, from before its first picture on.
  await page.evaluate(() => {
    const heights = new Set<number>()
    Object.assign(window, { heights })
    const look = () => {
      const card = document.querySelector<HTMLElement>('.react-flow__node[aria-label="Output, branch 1"]')
      if (card?.offsetHeight) heights.add(card.offsetHeight)
      requestAnimationFrame(look)
    }
    look()
  })
  await button(page, 'Flow').click()
  const box = node(page, 'Output, branch 1').getByTestId('preview')
  const spinner = box.locator('.animate-spin')
  await expect(spinner).toBeVisible()
  await expect(preview(page, 1)).toHaveCount(0)
  await expect(preview(page, 1)).toBeVisible()
  await expect(spinner).toHaveCount(0)
  const before = await pixels(preview(page, 1))
  await node(page, 'Adjust').getByRole('slider').first().press('Shift+ArrowRight')
  await expect(spinner).toBeVisible()
  await expect(spinner).toHaveCount(0)
  expect(await pixels(preview(page, 1))).not.toBe(before)
  expect(await page.evaluate(() => [...(window as unknown as { heights: Set<number> }).heights])).toHaveLength(1)
})

test('never shows the picture of a branch that has gone in one that took its place', async ({ page }) => {
  await openFlow(page)
  await addBranch(page)
  const old = await pixels(preview(page, 2))
  await node(page, 'Output, branch 2').focus()
  await page.keyboard.press('Delete')
  await expect(preview(page, 2)).toHaveCount(0)
  // Notes the first picture that the next branch shows.
  await page.evaluate(() => {
    const seen = new MutationObserver(() => {
      const canvas = document.querySelector<HTMLCanvasElement>('canvas[aria-label="Preview, Branch 2"]')
      if (!canvas) return
      seen.disconnect()
      requestAnimationFrame(() => Object.assign(window, { first: canvas.toDataURL() }))
    })
    seen.observe(document.body, { childList: true, subtree: true })
  })
  await add(page, 'New branch', 'Characters', 'Braille dots')
  await expect(preview(page, 2)).toBeVisible()
  await expect(page.locator('[data-testid="preview"][aria-busy="true"]')).toHaveCount(0)
  // Noted in the frame after the picture came, which a busy machine may not have reached yet.
  const first = await (await page.waitForFunction(() => (window as unknown as { first?: string }).first)).jsonValue()
  expect(first).not.toBe(old)
  expect(first).toBe(await pixels(preview(page, 2)))
})

test('tells nodes of one kind apart, and keeps the place with its node when another is deleted', async ({ page }) => {
  await openFlow(page)
  await add(page, 'Style layer in branch 1', 'Characters', 'ASCII')
  await expect(node(page, 'Style ASCII 2, branch 1')).toBeVisible()
  await expect(node(page, 'Style ASCII 1, branch 1')).toBeVisible()
  await expect(button(page, 'Style 2 menu, Branch 1')).toBeVisible()
  await add(page, 'Text in branch 1')
  await add(page, 'Text in branch 1')
  const second = node(page, 'Text 2, branch 1')
  await second.getByRole('textbox', { name: 'Words' }).fill('Second')
  await second.getByRole('textbox', { name: 'Words' }).blur()
  await second.focus()
  await page.keyboard.press('Enter')
  await page.keyboard.press('Shift+ArrowDown')
  const place = (await places(page))['Text 2, branch 1']
  await node(page, 'Text 1, branch 1').focus()
  await page.keyboard.press('Delete')
  await expect(second).toHaveCount(0)
  await expect.poll(async () => (await places(page))['Text, branch 1']).toBe(place)
})

test('says that a branch has the effect that is pressed for it', async ({ page }) => {
  await openFlow(page)
  await button(page, 'Effects').click()
  const grain = button(page.getByRole('list', { name: 'Effects' }), 'Grain')
  await grain.click()
  await expect(node(page, 'Effect Grain, branch 1')).toBeVisible()
  await grain.click()
  await expect(page.locator('[data-sonner-toast]').filter({ hasText: 'This branch has Grain already.' })).toBeVisible()
})

test('says that a reset beside other branches resets the adjustments of all', async ({ page }) => {
  await openFlow(page)
  await button(page, 'Main menu').click()
  await expect(page.getByRole('menuitem', { name: 'Reset everything' })).toBeVisible()
  await page.keyboard.press('Escape')
  await addBranch(page)
  await button(page, 'Main menu').click()
  await expect(page.getByRole('menuitem', { name: 'Reset branch 2, and the adjustments of all' })).toBeVisible()
})

test('leaves no node without a use when nodes are deleted', async ({ page }) => {
  await openFlow(page)
  await addBranch(page)
  await node(page, 'Adjust').focus()
  await page.keyboard.press('Delete')
  await node(page, 'Output, branch 2').focus()
  await page.keyboard.press('Delete')
  await expect(node(page, 'Output, branch 2')).toHaveCount(0)
  await expect(node(page, 'Style Halftone dots, branch 2')).toHaveCount(0)
  await expect(node(page, 'Adjust')).toBeFocused()
  const left = await names(page)
  // The last branch stays.
  await node(page, 'Style ASCII, branch 1').focus()
  await page.keyboard.press('Delete')
  expect(await names(page)).toEqual(left)
  await button(page, 'Undo').click()
  await expect(node(page, 'Output, branch 2')).toBeVisible()
})

/** Where each node lies on the graph, apart from how the graph is panned and zoomed. */
const places = (page: Page) =>
  nodes(page).evaluateAll((all) => Object.fromEntries(all.map((each) => [each.getAttribute('aria-label'), (each as HTMLElement).style.transform])))

test('reopens a project of several branches with the same graph', async ({ page, browser }) => {
  await openFlow(page)
  await addBranch(page)
  await add(page, 'Text in branch 2')
  await expect(node(page, 'Text, branch 2')).toBeVisible()
  await node(page, 'Output, branch 2').focus()
  await page.keyboard.press('Enter')
  await page.keyboard.press('Shift+ArrowDown')
  const before = await places(page)
  await button(page, 'Main menu').click()
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('menuitem', { name: 'Save project' }).click()])
  const path = await file.path()
  expect(JSON.parse(await readFile(path, 'utf8')).version).toBe(3)

  const other = await openElsewhere(browser, await readFile(path))
  await expect(node(other, 'Text, branch 2')).toBeVisible()
  await expect.poll(() => places(other)).toEqual(before)
  await other.context().close()
})

test('draws the branch that is not selected as the photo stands after a rotation is undone', async ({ page }) => {
  await openFlow(page)
  await addBranch(page)
  const thumbnail = node(page, 'Style ASCII, branch 1').locator('canvas[data-thumbnail]')
  await expect(thumbnail).toBeVisible()
  const upright = await pixels(thumbnail)
  await button(page, 'Studio').click()
  await page.getByRole('tab', { name: /^Crop/ }).click()
  await button(page, 'Rotate right').click()
  await button(page, 'Flow').click()
  await expect.poll(() => pixels(thumbnail)).not.toBe(upright)
  await button(page, 'Undo').click()
  await expect.poll(() => pixels(thumbnail)).toBe(upright)
})

test('shows the small photo turned as the picture is', async ({ page }) => {
  await openFlow(page)
  const small = node(page, 'Photo').getByRole('img', { name: 'Photo' })
  const size = () => small.evaluate((canvas: HTMLCanvasElement) => [canvas.width, canvas.height])
  const [width, height] = await size()
  expect(width).not.toBe(height)
  await button(page, 'Studio').click()
  await page.getByRole('tab', { name: /^Crop/ }).click()
  await button(page, 'Rotate right').click()
  await button(page, 'Flow').click()
  await expect.poll(size).toEqual([height, width])
})

test('keeps a switched off effect and its settings in a project of one branch', async ({ page, browser }) => {
  await openFlow(page)
  await add(page, 'Effect in branch 1', 'Grain')
  const grain = node(page, 'Effect Grain, branch 1')
  await value(grain, 'Coarseness').fill('3')
  await value(grain, 'Coarseness').press('Enter')
  const own = await value(grain, 'Coarseness').inputValue()
  await grain.getByRole('switch', { name: 'Bypass' }).click()
  await button(page, 'Main menu').click()
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('menuitem', { name: 'Save project' }).click()])
  const buffer = await readFile(await file.path())

  const other = await openElsewhere(browser, buffer)
  const opened = node(other, 'Effect Grain, branch 1')
  await expect(opened.getByRole('switch', { name: 'Bypass' })).toBeChecked()
  await opened.getByRole('switch', { name: 'Bypass' }).click()
  await expect(value(opened, 'Coarseness')).toHaveValue(own)
  await other.context().close()
})

test('carries the places of nodes along also after another photo is opened', async ({ page }) => {
  await openFlow(page)
  await addBranch(page)
  await add(page, 'Text in branch 2')
  await add(page, 'Text in branch 2')
  const second = node(page, 'Text 2, branch 2')
  await second.getByRole('textbox', { name: 'Words' }).fill('Second')
  await second.getByRole('textbox', { name: 'Words' }).blur()
  await second.focus()
  await page.keyboard.press('Enter')
  await page.keyboard.press('Shift+ArrowDown')
  const place = (await places(page))['Text 2, branch 2']
  const before = await pixels(preview(page, 2))
  await page.getByLabel('Photo file').setInputFiles(fileURLToPath(new URL('../../../public/samples/grey-studio.jpg', import.meta.url)))
  await expect.poll(() => pixels(preview(page, 2))).not.toBe(before)
  await node(page, 'Text 1, branch 2').focus()
  await page.keyboard.press('Delete')
  await expect(second).toHaveCount(0)
  await expect.poll(async () => (await places(page))['Text, branch 2']).toBe(place)
})

test('keeps a node where it was dragged, also in a project', async ({ page }) => {
  await openFlow(page)
  const before = (await places(page))['Output, branch 1']
  const header = (await node(page, 'Output, branch 1').getByRole('heading').boundingBox())!
  await page.mouse.move(header.x + 4, header.y + 4)
  await page.mouse.down()
  await page.mouse.move(header.x + 64, header.y + 124, { steps: 10 })
  await page.mouse.up()
  const after = (await places(page))['Output, branch 1']
  expect(after).not.toBe(before)
  await button(page, 'Studio').click()
  await button(page, 'Flow').click()
  await expect.poll(async () => (await places(page))['Output, branch 1']).toBe(after)
})

test('is used by keyboard alone', async ({ page }) => {
  await openFlow(page)
  await button(page, 'Add node').focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('menuitem', { name: 'New branch' })).toBeFocused()
  // Into the submenu, and into the group it opens on.
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('menuitem', { name: 'Characters', exact: true })).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('menuitem', { name: 'ASCII', exact: true })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(node(page, 'Output, branch 2')).toBeVisible()
  const added = nodes(page).and(page.locator('[data-id="2:style:0"]'))
  await expect(added).toBeFocused()

  const before = (await places(page))[(await added.getAttribute('aria-label'))!]
  await page.keyboard.press('Enter')
  await page.keyboard.press('ArrowDown')
  await expect.poll(async () => (await places(page))[(await added.getAttribute('aria-label'))!]).not.toBe(before)

  // The arrows of a setting are its own.
  const moved = await places(page)
  await added.getByRole('slider', { name: 'Detail' }).focus()
  await page.keyboard.press('ArrowRight')
  expect(await places(page)).toEqual(moved)

  await button(added, 'Style menu, Branch 2').focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('menuitem', { name: 'Add effect' })).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('menu').last().getByRole('menuitem').first()).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(nodes(page).and(page.locator('[data-id^="2:effect:"]'))).toBeFocused()
  await page.keyboard.press('Delete')
  await expect(page.locator('[data-id^="2:effect:"]')).toHaveCount(0)
})

test('brings every control that the keyboard reaches into the view', async ({ page }) => {
  await openFlow(page)
  for (let step = 0; step < 4; step++) await button(page, 'Zoom in').click()
  await node(page, 'Photo').focus()
  const outside: string[] = []
  for (let step = 0; step < 40; step++) {
    await page.keyboard.press('Tab')
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
    const lost = await page.evaluate(() => {
      const at = document.activeElement!
      if (!at.closest('.react-flow__node') || at.matches('.react-flow__node')) return
      const view = document.querySelector('[aria-label="Flow"]')!.getBoundingClientRect()
      const { left, top, width, height } = at.getBoundingClientRect()
      const [x, y] = [left + Math.min(width, 40) / 2, top + Math.min(height, 24) / 2]
      return x < view.left || x > view.right || y < view.top || y > view.bottom ? at.outerHTML.slice(0, 100) : undefined
    })
    if (lost) outside.push(lost)
  }
  expect(outside).toEqual([])
})

test('has no serious accessibility problem in either theme', async ({ page }) => {
  // Colors that are still changing with the theme would be judged half-drawn.
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await openFlow(page)
  await addBranch(page)
  await add(page, 'Effect in branch 2', 'Grain')
  await add(page, 'Style layer in branch 2', 'Characters', 'ASCII')
  await add(page, 'Text in branch 2')
  await expect(node(page, 'Text, branch 2')).toBeVisible()
  await expect(page.getByRole('menu')).toHaveCount(0)
  expect(await seriousProblems(page)).toEqual([])
  await page.getByRole('button', { name: /^Switch to (light|dark) theme$/ }).click()
  expect(await seriousProblems(page)).toEqual([])
})

test('offers no setting of movement for a still picture', async ({ page }) => {
  await openSample(page)
  await page.getByRole('combobox', { name: 'Style', exact: true }).click()
  await page.getByRole('option', { name: 'Falling code', exact: true }).click()
  await page.getByRole('tab', { name: /^Effects/ }).click()
  await page.getByRole('switch', { name: 'Grain' }).click()
  await expect(value(page, 'Coarseness')).toBeVisible()
  await expect(value(page, 'Changes a second')).toHaveCount(0)
  await page.getByRole('tab', { name: /^Style/ }).click()
  await expect(value(page, 'Detail')).toBeVisible()
  await expect(value(page, 'Falls a second')).toHaveCount(0)

  await button(page, 'Flow').click()
  await expect(value(node(page, 'Effect Grain, branch 1'), 'Coarseness')).toBeVisible()
  await expect(value(node(page, 'Style Falling code, branch 1'), 'Detail')).toBeVisible()
  await expect(value(page, 'Changes a second')).toHaveCount(0)
  await expect(value(page, 'Falls a second')).toHaveCount(0)
})

test('is not offered on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await openSample(page)
  await expect(button(page, 'Flow')).toHaveCount(0)
})
