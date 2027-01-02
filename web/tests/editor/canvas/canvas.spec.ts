import AxeBuilder from '@axe-core/playwright'
import { expect as baseExpect, test, type Locator, type Page } from '@playwright/test'
import type {} from './harness'

// Software WebGL draws slowly.
const expect = baseExpect.configure({ timeout: 45_000 })

const node = (page: Page, name: string) => page.locator(`.react-flow__node[aria-label="${name}"]`)
const nodes = (page: Page) => page.locator('.react-flow__node')
const wires = (page: Page) => page.locator('.react-flow__edge')
const handle = (of: Locator, id: string) => of.locator(`.react-flow__handle[data-handleid="${id}"]`)
const button = (page: Page | Locator, name: string) => page.getByRole('button', { name, exact: true })
const settings = (page: Page) => page.getByRole('complementary', { name: 'Node settings' })
const region = (page: Page) => page.getByRole('region', { name: 'Canvas' })
const panel = (page: Page) => page.getByRole('navigation', { name: 'Nodes to add' })
const graph = (page: Page) => page.evaluate(() => window.canvasHarness.canvas().graph)
const steps = (page: Page) => page.evaluate(() => window.canvasHarness.steps())

/** The wires of the graph, as `from>to`. */
const wired = async (page: Page) =>
  (await graph(page)).nodes.flatMap((each) => {
    const inputs =
      'inputs' in each
        ? each.inputs.map((input) => (typeof input === 'string' || input === null ? input : input.from))
        : 'input' in each
          ? [each.input]
          : []
    return inputs.flatMap((from) => (from ? [`${from}>${each.id}`] : []))
  })

async function open(page: Page, start = 'sample', theme = 'dark') {
  const problems: string[] = []
  page.on('pageerror', (error) => problems.push(error.message))
  page.on('console', (message) => message.type() === 'error' && problems.push(message.text()))
  await page.goto(`/tests/editor/canvas/harness.html?start=${start}&theme=${theme}`)
  await expect(region(page)).toBeVisible()
  if (start !== 'empty') await expect(page.getByRole('img', { name: 'Preview of Photo' })).toBeAttached()
  await drawn(page)
  return problems
}

/** Until every picture that is being drawn is there. */
const drawn = (page: Page) => expect(page.locator('[data-testid="preview"][aria-busy="true"]')).toHaveCount(0)

/** Chooses from the Add menu, opened by its key. */
async function add(page: Page, search: string) {
  await region(page).focus()
  await page.keyboard.press('a')
  const field = page.getByRole('dialog').getByRole('combobox')
  await field.fill(search)
  await field.press('Enter')
  await expect(page.getByRole('dialog')).toHaveCount(0)
}

async function fit(page: Page) {
  await button(page, 'Fit').click()
  await page.waitForTimeout(400)
}

const middle = async (of: Locator) => {
  const box = (await of.boundingBox())!
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

/** The title of a card, clear of its menu and its ports. */
const title = (page: Page, name: string) => node(page, name).getByRole('heading')

async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(to.x, to.y, { steps: 12 })
  await page.mouse.up()
}

const wire = async (page: Page, from: Locator, to: Locator, port: string) =>
  drag(page, await middle(handle(from, 'out')), await middle(handle(to, port)))

/** A place on the canvas, as a share of its size. */
async function spot(page: Page, across: number, down: number) {
  const box = (await region(page).boundingBox())!
  return { x: box.x + box.width * across, y: box.y + box.height * down }
}

/** A point on the line of a wire. */
/** A point of a wire where it can be clicked, the middle one or the nearest to it between the cards. */
const onWire = (page: Page, index = 0) =>
  wires(page)
    .nth(index)
    .locator('.react-flow__edge-path')
    .evaluate((path: SVGPathElement) => {
      const edge = path.closest('.react-flow__edge')
      for (let off = 0; off <= 0.5; off += 0.02) {
        for (const share of [0.5 - off, 0.5 + off]) {
          const at = path.getPointAtLength(path.getTotalLength() * share).matrixTransform(path.getScreenCTM()!)
          if (document.elementFromPoint(at.x, at.y)?.closest('.react-flow__edge') === edge) return { x: at.x, y: at.y }
        }
      }
      throw new Error('The wire is covered all along')
    })

/** Drops an entry of the side panel at a point. */
async function fromPanel(page: Page, label: string, at: { x: number; y: number }, group = /./) {
  const option = panel(page).getByRole('group', { name: group }).getByRole('option', { name: label, exact: true })
  const data = await page.evaluateHandle(() => new DataTransfer())
  await option.dispatchEvent('dragstart', { dataTransfer: data })
  await page.evaluate(
    ({ x, y, data }) => {
      const under = document.elementFromPoint(x, y)!
      for (const type of ['dragover', 'drop']) {
        under.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, dataTransfer: data }))
      }
    },
    { ...at, data },
  )
}

/** Whether a card stands whole in the canvas, which the sheet makes smaller. */
async function above(page: Page, name: string) {
  const card = (await node(page, name).boundingBox())!
  const canvas = (await region(page).boundingBox())!
  return card.y >= canvas.y && card.y + card.height <= canvas.y + canvas.height
}

/** The pairs of cards of which one lies on the other. */
const covering = (page: Page) =>
  nodes(page).evaluateAll((cards) => {
    const boxes = cards.map((card) => ({ name: card.getAttribute('aria-label'), box: card.getBoundingClientRect() }))
    return boxes.flatMap((one, i) =>
      boxes.slice(i + 1).flatMap((two) =>
        one.box.left < two.box.right && two.box.left < one.box.right && one.box.top < two.box.bottom && two.box.top < one.box.bottom ? [`${one.name} / ${two.name}`] : [],
      ),
    )
  })

/** Added by the keys and by duplicating, each with nothing wired, which is the highest a card is. */
async function addMany(page: Page) {
  for (const search of ['merge', 'characters ascii', 'text', 'image', 'mask', 'effects grain']) {
    await add(page, search)
    await page.waitForTimeout(300)
    expect(await covering(page)).toEqual([])
  }
  await region(page).focus()
  await page.keyboard.press('Control+a')
  await page.keyboard.press('Control+v')
  await page.keyboard.press('Control+c')
  await page.keyboard.press('Control+v')
  await page.waitForTimeout(500)
  expect(await covering(page)).toEqual([])
}

test.describe('at 1440px', () => {
  test.use({ viewport: { width: 1440, height: 900 } })

  test('has a card for every node, each added with nothing wired, which says what it needs', async ({ page }) => {
    const problems = await open(page, 'empty')
    for (const search of ['photo', 'image', 'text', 'adjust', 'characters ascii', 'effects grain', 'merge', 'mask', 'switch', 'compare', 'preview', 'export']) {
      await add(page, search)
    }
    await expect(nodes(page)).toHaveCount(12)
    expect(await wired(page)).toEqual([])
    await fit(page)
    await drawn(page)
    const needs: Record<string, string> = {
      Image: 'choose one',
      Text: 'wire one into its input',
      Adjust: 'wire one into its input',
      'Style ASCII': 'wire one into its input',
      'Effect Grain': 'wire one into its input',
      Merge: 'wire one into an input',
      Switch: 'wire one into First',
      Compare: 'wire one into Left',
      Preview: 'wire one into its input',
      Export: 'wire one into its input',
    }
    for (const [name, need] of Object.entries(needs)) await expect(node(page, name)).toContainText(need)
    // The others are not broken by them.
    for (const name of ['Photo', 'Mask']) await expect(node(page, name).getByRole('img', { name: `Preview of ${name}` })).toBeVisible()
    expect(await steps(page)).toBe(12)
    expect(problems).toEqual([])
  })

  test('never puts a node added by click or key on another', async ({ page }) => {
    await open(page)
    const panel = page.getByRole('navigation', { name: 'Nodes to add' })
    for (const name of ['Merge', 'Text', 'Adjust']) await panel.getByRole('option', { name, exact: true }).click()
    await page.waitForTimeout(300)
    expect(await covering(page)).toEqual([])
    await addMany(page)
  })

  test('opens the same menu at the pointer by a double click and by a key', async ({ page }) => {
    await open(page)
    // Under the cards, where one put at the very spot lies on none of them.
    const empty = await spot(page, 0.1, 0.65)
    await page.mouse.dblclick(empty.x, empty.y)
    await page.getByRole('dialog').getByRole('combobox').fill('merge')
    await page.keyboard.press('Enter')
    await expect(node(page, 'Merge')).toBeVisible()
    const card = (await node(page, 'Merge').boundingBox())!
    expect(Math.abs(card.x - empty.x)).toBeLessThan(40)
    expect(Math.abs(card.y - empty.y)).toBeLessThan(40)
    await expect(page.getByRole('dialog')).toHaveCount(0)
    const other = await spot(page, 0.6, 0.65)
    await page.mouse.move(other.x, other.y)
    await page.keyboard.press('a')
    await page.getByRole('dialog').getByRole('combobox').fill('mask')
    await page.keyboard.press('Enter')
    await expect(node(page, 'Mask')).toBeVisible()
    expect(Math.abs((await node(page, 'Mask').boundingBox())!.x - other.x)).toBeLessThan(40)
  })

  test('offers a wire let go on empty canvas only what fits, and wires what is chosen', async ({ page }) => {
    await open(page)
    await drag(page, await middle(handle(node(page, 'Style ASCII'), 'out')), await spot(page, 0.85, 0.15))
    const dialog = page.getByRole('dialog', { name: 'Add a node that fits' })
    await expect(dialog.getByRole('option', { name: 'Merge', exact: true })).toBeVisible()
    await expect(dialog.getByRole('option', { name: 'Photo', exact: true })).toHaveCount(0)
    await expect(dialog.getByRole('option', { name: 'Image', exact: true })).toHaveCount(0)
    await dialog.getByRole('option', { name: 'Grain', exact: true }).click()
    await expect(node(page, 'Effect Grain')).toBeVisible()
    expect(await wired(page)).toContain('ascii>grain')
  })

  test('puts a node dropped on a wire in between, from the panel and from the canvas', async ({ page }) => {
    await open(page)
    await fromPanel(page, 'Grain', await onWire(page))
    await expect(node(page, 'Effect Grain')).toBeVisible()
    expect((await wired(page)).sort()).toEqual(['grain>ascii', 'photo>grain'])
    await add(page, 'effects vignette')
    await fit(page)
    const from = await middle(title(page, 'Effect Vignette'))
    const before = await steps(page)
    await drag(page, from, await onWire(page))
    await expect.poll(async () => (await wired(page)).length).toBe(3)
    expect(await steps(page)).toBe(before + 1)
    await page.evaluate(() => window.canvasHarness.undo())
    await expect.poll(async () => Math.round((await middle(title(page, 'Effect Vignette'))).y)).toBe(Math.round(from.y))
  })

  test('takes a node moved by hand or by a held arrow as one step', async ({ page }) => {
    await open(page)
    const before = await steps(page)
    const from = await middle(title(page, 'Style ASCII'))
    await drag(page, from, { x: from.x, y: from.y + 100 })
    await expect.poll(() => steps(page)).toBe(before + 1)
    await node(page, 'Style ASCII').focus()
    const stood = (await node(page, 'Style ASCII').boundingBox())!
    for (let i = 0; i < 5; i++) await page.keyboard.down('ArrowDown')
    await page.keyboard.up('ArrowDown')
    await expect.poll(async () => (await node(page, 'Style ASCII').boundingBox())!.y).toBeGreaterThan(stood.y + 10)
    await expect.poll(() => steps(page)).toBe(before + 2)
    await page.evaluate(() => window.canvasHarness.undo())
    await expect.poll(async () => Math.round((await node(page, 'Style ASCII').boundingBox())!.y)).toBe(Math.round(stood.y))
  })

  test('takes a wire away by a button that says so, and offers none that has gone', async ({ page }) => {
    const problems = await open(page)
    const pick = async () => {
      const at = await onWire(page)
      await page.mouse.click(at.x, at.y)
    }
    await pick()
    await button(page, 'Remove wire').click()
    await expect.poll(() => wired(page)).toEqual([])
    await expect(region(page)).toBeFocused()
    await page.evaluate(() => window.canvasHarness.undo())
    await pick()
    await expect(button(page, 'Remove wire')).toBeEnabled()
    await drag(page, await middle(handle(node(page, 'Photo'), 'out')), await spot(page, 0.1, 0.1))
    await page.keyboard.press('Escape')
    await add(page, 'merge')
    await fit(page)
    await wire(page, node(page, 'Photo'), node(page, 'Merge'), 'inputs.0')
    const at = await onWire(page, 1)
    await page.mouse.click(at.x, at.y)
    await expect(button(page, 'Remove wire')).toBeEnabled()
    await page.evaluate(() => window.canvasHarness.undo())
    await expect(wires(page)).toHaveCount(1)
    await expect(button(page, 'Delete')).toBeDisabled()
    expect(problems).toEqual([])
  })

  test('keeps the focus on the canvas when what had it goes', async ({ page }) => {
    await open(page)
    await add(page, 'effects grain')
    await node(page, 'Effect Grain').getByRole('button', { name: 'Use the photo' }).focus()
    await page.keyboard.press('Enter')
    await expect(node(page, 'Effect Grain')).toBeFocused()
    for (const [card, item, left] of [['Effect Grain', 'Duplicate', 4], ['Effect Grain 2', 'Delete', 3]] as const) {
      await button(page, `${card} menu`).focus()
      await page.keyboard.press('Enter')
      await page.getByRole('menuitem', { name: item }).focus()
      await page.keyboard.press('Enter')
      await expect(nodes(page)).toHaveCount(left)
      await page.waitForTimeout(400)
      expect(await page.evaluate(() => document.activeElement?.closest('[role="region"]')?.getAttribute('aria-label'))).toBe('Canvas')
    }
    await node(page, 'Style ASCII').focus()
    await page.keyboard.press('Delete')
    await expect(region(page)).toBeFocused()
    await node(page, 'Photo').focus()
    await page.evaluate(() => window.canvasHarness.undo())
    await page.evaluate(() => window.canvasHarness.undo())
    await expect.poll(() => page.evaluate(() => document.activeElement !== document.body)).toBe(true)
  })

  test('gives the focus back when the menu opened on empty canvas is left', async ({ page }) => {
    await open(page)
    // Under the cards, where one put at the very spot lies on none of them.
    const empty = await spot(page, 0.1, 0.65)
    await page.mouse.dblclick(empty.x, empty.y)
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(region(page)).toBeFocused()
  })

  test('leaves the keys of the mask painter to it', async ({ page }) => {
    await open(page)
    await add(page, 'mask')
    await settings(page).getByRole('combobox', { name: 'Shows its input on' }).click()
    await page.getByRole('option', { name: 'A painted shape' }).click()
    await settings(page).getByRole('application').focus()
    await page.keyboard.press('Delete')
    await page.keyboard.press('Backspace')
    await expect(node(page, 'Mask')).toHaveCount(1)
  })

  test('gathers several by keys too while several are being selected', async ({ page }) => {
    await open(page)
    await button(page, 'Select several').click()
    for (const name of ['Photo', 'Style ASCII']) {
      await node(page, name).focus()
      await page.keyboard.press('Enter')
    }
    await expect(settings(page)).toContainText('2 nodes selected')
    await page.keyboard.press('Enter')
    await expect(settings(page).getByRole('heading', { name: 'Photo' })).toBeVisible()
    await expect(settings(page)).not.toContainText('nodes selected')
  })

  test('takes styles, looks and effects dragged from the panel', async ({ page }) => {
    await open(page)
    await fromPanel(page, 'Halftone dots', await spot(page, 0.5, 0.1))
    await expect(node(page, 'Style Halftone dots')).toContainText('wire one into its input')
    await fit(page)
    await fromPanel(page, 'Risograph', await middle(node(page, 'Style Halftone dots').getByTestId('preview')), /^Styles/)
    await expect(node(page, 'Style Risograph')).toBeVisible()
    await fit(page)
    await fromPanel(page, 'Green terminal', await spot(page, 0.5, 0.92))
    await expect(node(page, 'Effect CRT screen')).toBeVisible()
    await add(page, 'merge')
    await fit(page)
    await fromPanel(page, 'Banknote', await middle(node(page, 'Merge').getByTestId('preview')))
    await expect.poll(async () => (await wired(page)).filter((each) => each.endsWith('>merge')).length).toBe(1)
  })

  test('refuses a wire that cannot be while it is dragged, and says why', async ({ page }) => {
    await open(page)
    await add(page, 'merge')
    await add(page, 'characters ascii')
    await add(page, 'mask')
    await fit(page)
    await wire(page, node(page, 'Merge'), node(page, 'Style ASCII 2'), 'input')
    const before = await wired(page)
    const refused = async (from: Locator, to: Locator, why: string) => {
      const start = await middle(from)
      const end = await middle(to)
      await page.mouse.move(start.x, start.y)
      await page.mouse.down()
      await page.mouse.move(end.x, end.y, { steps: 12 })
      await expect(page.getByRole('status').filter({ hasText: why })).toBeVisible()
      await page.mouse.up()
      expect(await wired(page)).toEqual(before)
    }
    await refused(handle(node(page, 'Style ASCII 2'), 'out'), handle(node(page, 'Merge'), 'inputs.0'), 'This would make a loop.')
    await refused(handle(node(page, 'Mask'), 'out'), handle(node(page, 'Merge'), 'inputs.0'), 'This input needs a picture')
  })

  test('grows the inputs of a merge as they are wired, with blend, opacity and order', async ({ page }) => {
    await open(page)
    await add(page, 'merge')
    await fit(page)
    const merge = node(page, 'Merge')
    await expect(handle(merge, 'inputs.2')).toHaveCount(0)
    await wire(page, node(page, 'Photo'), merge, 'inputs.0')
    await wire(page, node(page, 'Style ASCII'), merge, 'inputs.1')
    await expect(handle(merge, 'inputs.2')).toHaveCount(1)
    await title(page, 'Merge').click()
    const opacity = settings(page).getByRole('textbox', { name: 'Opacity of input 2 value' })
    await opacity.fill('40')
    await opacity.press('Enter')
    await expect(merge).toContainText('40%')
    await button(settings(page), 'Lower input 2').click()
    await expect.poll(async () => (await wired(page)).filter((each) => each.endsWith('>merge'))).toEqual(['ascii>merge', 'photo>merge'])
    await expect(merge.getByRole('img', { name: 'Preview of Merge' })).toBeVisible()
  })

  test('selects, moves, copies, duplicates and deletes several, each as one step', async ({ page }) => {
    await open(page, 'twenty')
    await title(page, 'Effect Grain').click()
    await title(page, 'Effect Bloom').click({ modifiers: ['Control'] })
    await expect(settings(page)).toContainText('2 nodes selected')
    const places = () => page.evaluate(() => window.canvasHarness.canvas().positions)
    const before = await steps(page)
    const stood = (await node(page, 'Effect Grain').boundingBox())!
    await node(page, 'Effect Bloom').focus()
    await page.keyboard.press('ArrowDown')
    await expect.poll(async () => (await node(page, 'Effect Grain').boundingBox())!.y).toBeGreaterThan(stood.y)
    expect(await steps(page)).toBe(before + 1)
    expect((await places()).grain).toBeDefined()
    await page.keyboard.press('Control+c')
    await page.keyboard.press('Control+v')
    await expect(nodes(page)).toHaveCount(22)
    expect(await steps(page)).toBe(before + 2)
    await page.keyboard.press('Control+d')
    await expect(nodes(page)).toHaveCount(24)
    expect(await steps(page)).toBe(before + 3)
    await page.keyboard.press('Delete')
    await expect(nodes(page)).toHaveCount(22)
    expect(await steps(page)).toBe(before + 4)
    await region(page).focus()
    await page.keyboard.press('Escape')
    await node(page, 'Effect Grain 1').focus()
    await page.keyboard.press('Delete')
    // The neighbors in the chain are joined.
    await expect.poll(() => wired(page)).toContain('ascii>bloom')
    expect(await steps(page)).toBe(before + 5)
    await page.evaluate(() => window.canvasHarness.undo())
    await expect.poll(() => wired(page)).toContain('ascii>grain')
  })

  test('takes a drag of a slider as one step, and draws again only what follows from it', async ({ page }) => {
    await open(page, 'twenty')
    await title(page, 'Effect Vignette').click()
    await drawn(page)
    await page.evaluate(() => {
      const seen = new Set<string>()
      new MutationObserver((changes) => {
        for (const { target } of changes) {
          const card = (target as Element).closest('.react-flow__node')
          if (card && (target as Element).getAttribute('aria-busy') === 'true') seen.add(card.getAttribute('aria-label')!)
        }
      }).observe(document.body, { subtree: true, attributeFilter: ['aria-busy'] })
      Object.assign(window, { redrawn: seen })
    })
    const sizes = () =>
      nodes(page).evaluateAll((all) => all.map((each) => `${(each as HTMLElement).offsetWidth}x${(each as HTMLElement).offsetHeight}`))
    const sized = await sizes()
    const before = await steps(page)
    const slider = settings(page).locator('[data-slot="slider"]').first()
    const track = (await slider.boundingBox())!
    await drag(page, { x: track.x + track.width * 0.2, y: track.y + track.height / 2 }, { x: track.x + track.width * 0.9, y: track.y + track.height / 2 })
    await expect.poll(() => steps(page)).toBe(before + 1)
    await drawn(page)
    expect(await sizes()).toEqual(sized)
    const redrawn = await page.evaluate(() => [...(window as unknown as { redrawn: Set<string> }).redrawn])
    expect(redrawn).toContain('Effect Vignette')
    for (const untouched of ['Effect Bloom', 'Photo', 'Style ASCII']) expect(redrawn).not.toContain(untouched)
  })

  test('wires, sets and removes by keyboard alone', async ({ page }) => {
    await open(page)
    await add(page, 'merge')
    await expect(node(page, 'Merge')).toBeFocused()
    for (const [label, from] of [['Input 1 from', 'Photo'], ['Input 2 from', 'Style ASCII']] as const) {
      // Two or three short choices are buttons side by side, more are a list.
      const group = settings(page).getByRole('group', { name: label })
      if (await group.count()) {
        await group.getByRole('button', { name: from }).focus()
        await page.keyboard.press('Enter')
      } else {
        await settings(page).getByRole('combobox', { name: label }).focus()
        await page.keyboard.press('Enter')
        await page.locator('[data-slot="select-item"]:visible').filter({ hasText: from }).focus()
        await page.keyboard.press('Enter')
        await expect(page.locator('[data-slot="select-item"]:visible')).toHaveCount(0)
      }
    }
    await expect.poll(async () => (await wired(page)).filter((each) => each.endsWith('>merge'))).toEqual(['photo>merge', 'ascii>merge'])
    await node(page, 'Merge').focus()
    await page.keyboard.press('Delete')
    await expect(node(page, 'Merge')).toHaveCount(0)
  })

  test('shows two pictures at a divider, and exports from an export node', async ({ page }) => {
    await open(page, 'twenty')
    await expect(node(page, 'Compare').getByRole('img', { name: 'Left side of Compare' })).toBeVisible()
    await expect(node(page, 'Compare').getByRole('img', { name: 'Right side of Compare' })).toBeVisible()
    await title(page, 'Export').click()
    await button(settings(page), 'Export').click()
    expect(await page.evaluate(() => window.canvasHarness.exported)).toEqual(['export'])
  })

  test('adds a picture of the user to an image node', async ({ page }) => {
    await open(page)
    await add(page, 'image')
    await settings(page).getByLabel('Picture file').setInputFiles('tests/portraits/curls.jpg')
    await expect(node(page, 'Image').getByRole('img', { name: 'Preview of Image' })).toBeVisible()
    await drawn(page)
    await expect(node(page, 'Image')).not.toContainText('Needs')
  })

  test('paints the shape of a mask', async ({ page }) => {
    await open(page)
    await add(page, 'mask')
    await settings(page).getByRole('combobox', { name: 'Shows its input on' }).click()
    await page.getByRole('option', { name: 'A painted shape' }).click()
    await settings(page).getByRole('application').focus()
    await page.keyboard.press('Space')
    await expect.poll(async () => (await graph(page)).nodes.find((each) => each.type === 'mask')).toMatchObject({ source: 'shape', strokes: [{}] })
  })

  test('explains an empty canvas, from which two styles are merged', async ({ page }) => {
    const problems = await open(page, 'empty')
    await expect(page.getByRole('heading', { name: 'Build a picture from nodes' })).toBeVisible()
    await button(page, 'Add the photo').click()
    for (const style of ['ASCII', 'Halftone dots']) {
      await panel(page).getByRole('option', { name: style, exact: true }).click()
      await fit(page)
      await button(page, 'Use the photo').click()
    }
    await panel(page).getByRole('option', { name: 'Merge', exact: true }).click()
    await fit(page)
    await wire(page, node(page, 'Style ASCII'), node(page, 'Merge'), 'inputs.0')
    await wire(page, node(page, 'Style Halftone dots'), node(page, 'Merge'), 'inputs.1')
    await drawn(page)
    await expect(node(page, 'Merge').getByRole('img', { name: 'Preview of Merge' })).toBeVisible()
    expect((await graph(page)).output).toBe('merge')
    expect(problems).toEqual([])
  })
})

test.describe('at 390px by touch', () => {
  test.use({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true })

  test('never puts a node added by key on another on a narrow screen', async ({ page }) => {
    await open(page)
    await addMany(page)
  })

  test('adds, wires by two taps, and sets in a sheet at the bottom', async ({ page }) => {
    await open(page)
    await expect(panel(page)).toHaveCount(0)
    await button(page, 'Add node').tap()
    await page.getByRole('dialog').getByRole('option', { name: 'Merge', exact: true }).tap()
    await expect(node(page, 'Merge')).toBeVisible()
    await button(page, 'Close settings').tap()
    await expect(settings(page)).toHaveCount(0)
    await button(page, 'Fit').tap()
    await page.waitForTimeout(400)
    await handle(node(page, 'Style ASCII'), 'out').tap()
    await handle(node(page, 'Merge'), 'inputs.0').tap()
    await expect.poll(() => wired(page)).toContain('ascii>merge')
    await title(page, 'Style ASCII').tap()
    await expect(settings(page).getByRole('slider').first()).toBeAttached()
    const sheet = (await settings(page).boundingBox())!
    expect(sheet.width).toBe(390)
    expect(sheet.y).toBeGreaterThan(300)
    // The node the sheet is for stands in what is left of the canvas.
    await expect.poll(() => above(page, 'Style ASCII')).toBe(true)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  })

  test('keeps a node that was just added above the sheet, and focus on the canvas when it is shut', async ({ page }) => {
    await open(page)
    for (const name of ['Merge', 'Mask']) {
      await button(page, 'Add node').tap()
      await page.getByRole('dialog').getByRole('option', { name, exact: true }).tap()
      await expect.poll(() => above(page, name)).toBe(true)
    }
    await button(page, 'Close settings').tap()
    await expect(node(page, 'Mask')).toBeFocused()
  })

  test('gathers several by taps', async ({ page }) => {
    await open(page)
    // The first view is of the shown node, and these two are off to its side.
    await button(page, 'Fit').tap()
    await button(page, 'Select several').tap()
    await title(page, 'Photo').tap()
    await title(page, 'Style ASCII').tap()
    await expect(settings(page)).toContainText('2 nodes selected')
    await button(page, 'Duplicate').last().tap()
    await expect(nodes(page)).toHaveCount(4)
  })
})

for (const theme of ['dark', 'light']) {
  for (const width of [1440, 390]) {
    test(`has no serious problem that axe finds, ${theme}, ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: width === 390 ? 780 : 900 })
      const shot = (state: string) => page.screenshot({ path: `${process.env.SHOTS ?? test.info().outputDir}/${width}-${theme}-${state}.png` })
      const check = async (state: string) => {
        await shot(state)
        const { violations } = await new AxeBuilder({ page }).analyze()
        const serious = violations
          .filter(({ impact }) => impact === 'serious' || impact === 'critical')
          .map(({ id, nodes }) => `${state} ${id}: ${nodes.map((each) => each.target.join(' ')).join(', ')}`)
        expect.soft(serious).toEqual([])
      }
      await open(page, 'twenty', theme)
      await check('graph')
      await button(page, 'Add node').click()
      await page.waitForTimeout(300)
      await check('menu')
      await open(page, 'sample', theme)
      await title(page, 'Style ASCII').click()
      await drawn(page)
      await check('settings')
      await open(page, 'empty', theme)
      await check('empty')
    })
  }
}
