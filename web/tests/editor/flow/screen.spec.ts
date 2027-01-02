/** The canvas as a screen: where what is added goes, what fits in its panels and how it is marked. */
import { fileURLToPath } from 'node:url'
import AxeBuilder from '@axe-core/playwright'
import { expect as baseExpect, test, type Locator, type Page } from '@playwright/test'

// Software WebGL draws slowly.
const expect = baseExpect.configure({ timeout: 60_000 })

test.beforeEach(({ page }) =>
  page.addInitScript(() => {
    if (!localStorage.getItem('portraitator-cutout')) localStorage.setItem('portraitator-cutout', 'off')
  }),
)

const button = (page: Page | Locator, name: string) => page.getByRole('button', { name, exact: true })
const region = (page: Page) => page.getByRole('region', { name: 'Canvas' })
const node = (page: Page, name: string | RegExp) => page.getByRole('group', { name, exact: true })
const nodes = (page: Page) => page.locator('.react-flow__node')
const settings = (page: Page) => page.getByRole('complementary', { name: 'Node settings' })
const drawn = (page: Page) => expect(page.locator('[data-testid="preview"][aria-busy="true"]')).toHaveCount(0)
const artwork = (page: Page) => page.getByTestId('artwork')
const zoom = (page: Page) => page.locator('.react-flow__viewport').evaluate((view) => new DOMMatrix(getComputedStyle(view).transform).a)
const box = async (of: Locator) => (await of.boundingBox())!

async function openFlow(page: Page) {
  await page.goto('/')
  await expect(artwork(page)).toBeVisible()
  await expect(artwork(page)).toHaveAttribute('aria-busy', 'false')
  await button(page, 'Close').click()
  await button(page, 'Flow').click()
  await expect(page.getByRole('img', { name: 'Preview of Photo' })).toBeVisible()
  await drawn(page)
}

/** Chooses from the Add menu, opened by its button, which puts it after what is there. */
async function add(page: Page, search: string) {
  const count = await nodes(page).count()
  await button(page, 'Add node').click()
  const field = page.getByRole('dialog').getByRole('combobox')
  await field.fill(search)
  await field.press('Enter')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(nodes(page)).not.toHaveCount(count)
}

async function wire(page: Page, field: string, source: string) {
  await settings(page).getByRole('combobox', { name: field }).click()
  await page.locator('[data-slot="select-content"]:visible').getByRole('option', { name: source, exact: true }).click()
  await expect(page.locator('[data-slot="select-content"]:visible')).toHaveCount(0)
}

async function empty(page: Page) {
  await region(page).focus()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.press('Delete')
  await expect(nodes(page)).toHaveCount(0)
}

/** Where each card stands, on the canvas. */
const places = (page: Page) =>
  nodes(page).evaluateAll((all) => Object.fromEntries(all.map((each) => [each.getAttribute('aria-label')!, new DOMMatrix((each as HTMLElement).style.transform).e])))

test('puts what is added and what takes a picture to the right of its sources, and a new merge shows both', async ({ page }) => {
  await openFlow(page)
  await empty(page)
  await expect(page.getByRole('group', { name: 'Examples' })).toHaveCount(1)
  await add(page, 'photo')
  await add(page, 'combine merge')
  await add(page, 'styles halftone')
  await add(page, 'styles ascii')
  const at = await places(page)
  expect(at['Merge']).toBeGreaterThan(at['Photo']!)
  await node(page, 'Merge').click()
  await expect(settings(page).getByRole('combobox', { name: 'Input 1 from' })).toBeVisible()
  await expect(settings(page).getByRole('combobox', { name: 'Mask 1 from' })).toBeVisible()
  await wire(page, 'Input 1 from', 'Style Halftone dots')
  await wire(page, 'Input 2 from', 'Style ASCII')
  // What was moved to stand after its sources is still in sight.
  const [canvas, moved] = [await box(region(page)), await box(node(page, 'Merge'))]
  expect(moved.x).toBeGreaterThanOrEqual(canvas.x)
  expect(moved.x + moved.width).toBeLessThanOrEqual(canvas.x + canvas.width)
  const wired = await places(page)
  for (const [name, x] of Object.entries(wired)) if (name !== 'Merge') expect(wired['Merge'], name).toBeGreaterThanOrEqual(x + 240)
  // Half of the second, so that both show; a mask says where it shows, and takes that back.
  await expect(node(page, 'Merge')).toContainText('normal, 50%')
  await expect(settings(page).getByRole('combobox', { name: 'Mask 2 from' })).toBeVisible()
  await expect(settings(page).locator('h4')).toHaveCount(0)
  await add(page, 'mask')
  await node(page, 'Merge').click()
  await wire(page, 'Mask 2 from', 'Mask')
  await expect(node(page, 'Merge')).toContainText('normal, 100%')
  await button(page, 'Undo').click()
  await expect(node(page, 'Merge')).toContainText('normal, 50%')
  for (const style of ['Style Halftone dots', 'Style ASCII']) {
    await button(page, 'Fit').click()
    await node(page, style).getByRole('heading').click()
    await wire(page, 'Picture from', 'Photo')
  }
  await node(page, 'Merge').click()
  await button(page, 'Fit').click()
  await expect(node(page, 'Merge').getByRole('img', { name: 'Preview of Merge' })).toBeVisible()
  await drawn(page)
  await page.screenshot({ path: `${process.env.TMPDIR}/flow-joined/merge-just-added.png` })
})

test('marks cards without cutting a title, moving a card, or drawing a white edge', async ({ page }) => {
  await openFlow(page)
  await add(page, 'styles halftone')
  await add(page, 'effect subject outline')
  const cut = () => nodes(page).locator('h3').evaluateAll((all) => all.filter((each) => each.scrollWidth > each.clientWidth).map((each) => each.textContent))
  const heights = () => nodes(page).evaluateAll((all) => all.map((each) => (each as HTMLElement).offsetHeight))
  const before = await heights()
  await button(node(page, /^Style Halftone/), 'Style Halftone dots menu').click()
  await page.getByRole('menuitem', { name: 'Edit in Studio' }).click()
  await expect(node(page, /^Style Halftone/)).toContainText('Shown')
  await expect(node(page, /^Style Halftone/)).toContainText('In Studio')
  expect(await heights()).toEqual(before)
  expect(await cut()).toEqual([])
  for (const theme of ['dark', 'light']) {
    await node(page, /^Style Halftone/).locator('h3').click()
    const marks = await node(page, /^Style Halftone/).evaluate((element) => {
      const card = element.firstElementChild!
      const ring = getComputedStyle(document.documentElement).getPropertyValue('--ring').trim()
      return { ring, edge: getComputedStyle(card).borderTopColor, around: getComputedStyle(card).boxShadow }
    })
    const grey = theme === 'dark' ? 'rgb(161, 161, 170)' : 'rgb(82, 82, 91)'
    expect(marks.edge, theme).toBe(grey)
    expect(marks.around, theme).toContain(`${grey} 0px 0px 0px 2px`)
    if (theme === 'dark') await button(page, 'Switch to light theme').click()
  }
})

for (const width of [1440, 1024]) {
  test(`fits every tab of a style in its settings at ${width} pixels`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 })
    await openFlow(page)
    await nodes(page).filter({ hasText: 'Style' }).click()
    const panel = await box(settings(page))
    for (const tab of await settings(page).getByRole('tab').all()) {
      const { x, width: wide } = await box(tab)
      expect(x + wide).toBeLessThanOrEqual(panel.x + panel.width)
    }
    expect(await settings(page).evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0)
    await drawn(page)
    await page.screenshot({ path: `${process.env.TMPDIR}/flow-joined/style-settings-${width}.png` })
  })
}

test('has Export and Open photo, the panel color, and a top bar of what the canvas does', async ({ page }) => {
  await openFlow(page)
  for (const name of ['Crop', 'Add text', 'Compare']) await expect(button(page, name)).toHaveCount(0)
  const level = page.getByRole('button', { name: /^Zoom level \d+%$/ })
  const shown = async () => Number((await level.textContent())!.replace('%', ''))
  await expect.poll(async () => Math.abs((await shown()) - (await zoom(page)) * 100)).toBeLessThan(1)
  const before = await zoom(page)
  await button(page, 'Zoom in').click()
  await expect.poll(() => zoom(page)).toBeGreaterThan(before)
  await level.click()
  await page.getByRole('menuitem', { name: '100%' }).click()
  await expect.poll(() => zoom(page)).toBe(1)
  await expect(level).toHaveText('100%')
  await page.screenshot({ path: `${process.env.TMPDIR}/flow-joined/top-bar-flow.png`, clip: { x: 0, y: 0, width: 1280, height: 60 } })
  await button(page, 'Fit').click()
  const colors = await page.evaluate(() =>
    ['[aria-label="Nodes to add"]', '[aria-label="Node settings"]', 'header'].map((each) => {
      let element: Element | null = document.querySelector(each)
      while (element && getComputedStyle(element).backgroundColor === 'rgba(0, 0, 0, 0)') element = element.parentElement
      return getComputedStyle(element!).backgroundColor
    }),
  )
  expect(new Set(colors).size).toBe(1)
  await button(region(page).locator('..'), 'Export').click()
  await expect(page.getByRole('dialog')).toContainText('Export')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), button(node(page, 'Photo'), 'Open photo').click()])
  expect(chooser.isMultiple()).toBe(false)
})

test('keeps the canvas where it is while a moving node is chosen and let go', async ({ page }) => {
  await openFlow(page)
  await add(page, 'effects grain')
  await button(node(page, /Grain/), 'Use the photo').click()
  await settings(page).getByRole('slider', { name: 'Speed' }).press('End')
  const held = await box(region(page))
  await expect(button(page, 'Play').or(button(page, 'Pause'))).toBeVisible()
  await region(page).press('Escape')
  await expect(settings(page)).toContainText('Select a node')
  await expect(button(page, 'Play').or(button(page, 'Pause'))).toBeVisible()
  expect(await box(region(page))).toEqual(held)
})

test('says that an example took the place of the canvas, and takes it back', async ({ page }) => {
  await openFlow(page)
  const names = () => nodes(page).evaluateAll((all) => all.map((each) => each.getAttribute('aria-label')))
  const held = await names()
  // One that is leaving is still in the page for a moment.
  const toast = page.locator('[data-sonner-toast][data-removed="false"]').filter({ hasText: 'Replaced the canvas with the example.' })
  await button(settings(page), 'A style on a style').click()
  await expect(toast).toBeVisible()
  await expect(page.getByRole('region', { name: /^Notifications/ })).toHaveAttribute('aria-live', 'polite')
  await button(toast, 'Undo').click()
  await expect.poll(names).toEqual(held)
  // A later change is not what the toast would take back, so it goes.
  await button(settings(page), 'A style on a style').click()
  await expect(toast).toBeVisible()
  await add(page, 'styles halftone')
  await expect(toast).toHaveCount(0)
})

test('shows the cutout and where to drop a file over the canvas', async ({ page }) => {
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  await page.route('**/models/modnet-fp16-*.onnx', async (route) => {
    await held
    await route.continue()
  })
  await page.addInitScript(() => localStorage.setItem('portraitator-cutout', 'on'))
  await openFlow(page)
  await region(page).dispatchEvent('dragenter', { dataTransfer: await page.evaluateHandle(() => {
    const data = new DataTransfer()
    data.items.add(new File([''], 'a.png', { type: 'image/png' }))
    return data
  }) })
  await expect(page.getByText('Drop to open')).toBeVisible()
  await page.getByLabel('Photo file').setInputFiles(fileURLToPath(new URL('../../../public/samples/grey-studio.jpg', import.meta.url)))
  const status = page.getByTestId('cutout-status')
  await expect(status).toContainText(/Cutting out the person|Downloading the cutout model/)
  await button(status, 'Cancel').click()
  await expect(status).toContainText('The cutout was cancelled.')
  release()
})

test('asks for the cutout in the settings of a mask of the person', async ({ page }) => {
  await openFlow(page)
  await add(page, 'mask')
  await expect(button(settings(page), 'Cut out the person')).toBeVisible()
})

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

  test('shows an added node at a size that is read, with its ports above the sheet', async ({ page }) => {
    await openFlow(page)
    await button(page, 'Fit').tap()
    await expect.poll(() => zoom(page)).toBeLessThan(0.8)
    await add(page, 'combine merge')
    await expect.poll(() => zoom(page)).toBeGreaterThanOrEqual(0.8)
    const sheet = await box(settings(page))
    await expect
      .poll(async () => {
        const card = await box(node(page, 'Merge'))
        const port = await box(node(page, 'Merge').locator('.react-flow__handle').nth(1))
        return card.x >= 0 && card.x + card.width <= 390 && port.y + port.height < sheet.y && card.y > 48
      })
      .toBe(true)
    await page.screenshot({ path: `${process.env.TMPDIR}/flow-joined/flow-390-added.png` })
  })

  test('has its headings in order', async ({ page }) => {
    await openFlow(page)
    const { violations } = await new AxeBuilder({ page }).withRules(['heading-order']).analyze()
    expect(violations).toEqual([])
  })

  test('has targets that a finger finds, and lists the examples after the nodes', async ({ page }) => {
    await openFlow(page)
    await button(page, 'Add node').tap()
    const dialog = page.getByRole('dialog')
    const last = await box(dialog.getByRole('option').last())
    const examples = await box(dialog.getByRole('group', { name: 'Examples' }))
    expect(examples.y).toBeGreaterThanOrEqual(last.y + last.height)
    expect((await box(dialog.getByRole('listbox').locator('..'))).height).toBeGreaterThan(250)
    await dialog.getByRole('combobox').fill('effect grain')
    await dialog.getByRole('option').first().tap()
    await expect(settings(page)).toBeVisible()
    const grain = node(page, /Grain/)
    const high = async (of: Locator) => (await box(of)).height
    const scale = await zoom(page)
    expect((await high(grain.getByRole('button', { name: /menu$/ }))) / scale).toBeGreaterThanOrEqual(43.5)
    const hit = await grain.getByRole('switch').evaluate((element) => {
      const { top, bottom } = getComputedStyle(element, '::after')
      return (element as HTMLElement).offsetHeight - parseFloat(top) - parseFloat(bottom)
    })
    expect(hit).toBeGreaterThanOrEqual(44)
    await button(page, 'Close settings').tap()
    await grain.locator('h3').tap()
    for (const field of await settings(page).getByRole('combobox').all()) expect(await high(field)).toBeGreaterThanOrEqual(43.5)
  })
})

test('takes the example toast away at any change of the canvas, and on leaving Flow', async ({ page }) => {
  await openFlow(page)
  const toast = page.locator('[data-sonner-toast][data-removed="false"]').filter({ hasText: 'Replaced the canvas with the example.' })
  const take = async () => {
    await region(page).press('Escape')
    await button(settings(page), 'A style on a style').click()
    await expect(toast).toBeVisible()
  }
  // Gone at once, well before it would go by itself.
  const gone = () => expect(toast).toHaveCount(0, { timeout: 1500 })
  await take()
  await nodes(page).first().focus()
  await page.keyboard.press('Enter')
  await expect(toast).toBeVisible()
  await page.keyboard.press('ArrowDown')
  await gone()
  await take()
  await button(page, 'Tidy up').click()
  await gone()
  await take()
  await button(page, 'Studio').click()
  await gone()
})

test('keeps every wire under the cards, and a chosen wire can be picked between them', async ({ page }) => {
  await openFlow(page)
  // The photo's wire to the merge passes the styles that stand between them.
  const graph = {
    version: 3,
    nodes: [
      { id: 'photo', type: 'photo' },
      { id: 'a', type: 'style', input: 'photo', style: { id: 'ascii' } },
      { id: 'b', type: 'style', input: 'a', style: { id: 'halftone' } },
      { id: 'm', type: 'merge', inputs: [{ from: 'photo' }, { from: 'b', opacity: 0.5 }] },
    ],
    output: 'm',
  }
  await page.evaluate((hash) => void (location.hash = hash), `look=${Buffer.from(JSON.stringify(graph)).toString('base64url')}`)
  await expect(nodes(page)).toHaveCount(4)
  await button(page, 'Fit').click()
  await page.waitForTimeout(500)
  /** The titles of cards that a wire lies over somewhere along them. */
  const covered = () =>
    nodes(page).locator('h3').evaluateAll((titles) =>
      titles.flatMap((title) => {
        const { x, y, width, height } = title.getBoundingClientRect()
        for (let i = 0; i <= 20; i++) {
          for (let j = 1; j < 6; j++) {
            if (document.elementFromPoint(x + (width * i) / 20, y + (height * j) / 6)?.closest('.react-flow__edge')) return [title.textContent]
          }
        }
        return []
      }),
    )
  for (const node of await nodes(page).all()) {
    await node.focus()
    await page.keyboard.press('Enter')
    expect(await covered()).toEqual([])
    await page.keyboard.press('Escape')
  }
  const wire = page.locator('.react-flow__edge').first()
  const middle = await wire.locator('.react-flow__edge-path').evaluate((path: SVGPathElement) => {
    const at = path.getPointAtLength(path.getTotalLength() / 2).matrixTransform(path.getScreenCTM()!)
    return { x: at.x, y: at.y }
  })
  const line = () => wire.locator('.react-flow__edge-path').evaluate((path) => ({ width: parseFloat(getComputedStyle(path).strokeWidth), color: getComputedStyle(path).stroke }))
  const plain = await line()
  await page.mouse.click(middle.x, middle.y)
  await expect(button(page, 'Remove wire')).toBeEnabled()
  const chosen = await line()
  expect(chosen.width).toBeGreaterThan(plain.width)
  expect(chosen.color).not.toBe(plain.color)
})


/** How the canvas is moved, at every frame until it has stood still. */
const views = (page: Page, act: () => Promise<unknown>) =>
  page.evaluate(() => {
    const view = document.querySelector<HTMLElement>('.react-flow__viewport')!
    const seen = [view.style.transform]
    new MutationObserver(() => {
      if (seen.at(-1) !== view.style.transform) seen.push(view.style.transform)
    }).observe(view, { attributes: true })
    Object.assign(window, { seen })
  })
    .then(act)
    .then(() => page.waitForTimeout(800))
    .then(() => page.evaluate(() => (window as unknown as { seen: string[] }).seen))

/** The cards that are not wholly in the room of the canvas, or lie under its map. */
const outOfSight = async (page: Page) => {
  const room = await box(region(page))
  const map = await box(page.locator('.react-flow__minimap'))
  const out: (string | null)[] = []
  for (const card of await nodes(page).all()) {
    const { x, y, width, height } = await box(card)
    const inside = x >= room.x && y >= room.y && x + width <= room.x + room.width && y + height <= room.y + room.height
    if (!inside || (x + width > map.x && y + height > map.y)) out.push(await card.getAttribute('aria-label'))
  }
  return out
}

test('keeps the view where what is added is in sight, and moves it no further than that takes', async ({ page }) => {
  await openFlow(page)
  await empty(page)
  await button(page, 'Add the photo').click()
  await drawn(page)
  const first = await box(node(page, 'Photo'))
  for (const add of ['ASCII', 'Retro dither']) {
    await region(page).press('Escape')
    await node(page, 'Photo').locator('h3').click()
    await button(page, 'Add node').click()
    await page.getByRole('dialog').getByRole('combobox').fill(add)
    await page.getByRole('dialog').getByRole('combobox').press('Enter')
    await page.waitForTimeout(800)
  }
  await add(page, 'combine merge')
  await page.waitForTimeout(800)
  // All of it fits at this zoom, so all of it shows.
  expect(await outOfSight(page)).toEqual([])
  const after = await box(node(page, 'Photo'))
  expect(Math.abs(after.x - first.x)).toBeLessThan(400)
})

for (const motion of ['no-preference', 'reduce'] as const) {
  test(`moves to what does not fit ${motion === 'reduce' ? 'at once under reduced motion' : 'over a short time'}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: motion })
    await openFlow(page)
    for (let i = 0; i < 4; i++) await button(page, 'Zoom in').click()
    await page.waitForTimeout(800)
    const seen = await views(page, () => add(page, 'styles ascii'))
    if (motion === 'reduce') expect(seen).toHaveLength(2)
    else expect(seen.length).toBeGreaterThan(4)
    const [room, card] = [await box(region(page)), await box(nodes(page).last())]
    // The side its ports are read from is in sight, by no more than their room.
    expect(card.x).toBeGreaterThanOrEqual(room.x)
    expect(card.y).toBeGreaterThanOrEqual(room.y)
  })
}

test('brings back the view from before an example with its Undo', async ({ page }) => {
  await openFlow(page)
  await button(page, 'Zoom out').click()
  await page.waitForTimeout(500)
  const view = () => page.locator('.react-flow__viewport').evaluate((element) => (element as HTMLElement).style.transform)
  const before = await view()
  const cards = () => nodes(page).evaluateAll((all) => all.map((each) => each.getAttribute('aria-label')))
  const stood = await cards()
  await region(page).press('Escape')
  await button(settings(page), 'Paper texture over a portrait').click()
  await expect.poll(cards).not.toEqual(stood)
  await expect.poll(view).not.toBe(before)
  await drawn(page)
  await button(page.locator('[data-sonner-toast]'), 'Undo').click()
  await expect.poll(cards).toEqual(stood)
  await expect.poll(view).toBe(before)
})
