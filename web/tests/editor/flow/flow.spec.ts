/** The canvas of nodes in the editor: one document with Studio, its history and its saved forms. */
import { readFile } from 'node:fs/promises'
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
const names = (page: Page) => nodes(page).evaluateAll((all) => all.map((each) => each.getAttribute('aria-label')))
const settings = (page: Page) => page.getByRole('complementary', { name: 'Node settings' })
const drawn = (page: Page) => expect(page.locator('[data-testid="preview"][aria-busy="true"]')).toHaveCount(0)
const artwork = (page: Page) => page.getByTestId('artwork')
const pixels = (page: Page) => artwork(page).evaluate((element: HTMLCanvasElement) => element.toDataURL())

async function openSample(page: Page) {
  await page.goto('/')
  await expect(artwork(page)).toBeVisible()
  await expect(artwork(page)).toHaveAttribute('aria-busy', 'false')
  await button(page, 'Close').click()
}

async function openFlow(page: Page) {
  await button(page, 'Flow').click()
  await expect(page.getByRole('img', { name: 'Preview of Photo' })).toBeVisible()
  await drawn(page)
}

/** Chooses from the Add menu, opened by its key. */
async function add(page: Page, search: string) {
  await region(page).focus()
  await page.keyboard.press('a')
  const field = page.getByRole('dialog').getByRole('combobox')
  await field.fill(search)
  await field.press('Enter')
  await expect(page.getByRole('dialog')).toHaveCount(0)
}

async function saveProject(page: Page) {
  await button(page, 'Main menu').click()
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('menuitem', { name: 'Save project' }).click()])
  return readFile(await file.path())
}

async function seriousProblems(page: Page) {
  const { violations } = await new AxeBuilder({ page }).analyze()
  return violations
    .filter(({ impact }) => impact === 'serious' || impact === 'critical')
    .map(({ id, nodes }) => `${id}: ${nodes.map((each) => each.target.join(' ')).join(', ')}`)
}

test('loads the graph library only once Flow is opened', async ({ page }) => {
  const asked: string[] = []
  page.on('request', (request) => asked.push(request.url()))
  await openSample(page)
  expect(asked.filter((url) => /xyflow|CanvasScreen/.test(url))).toEqual([])
  await openFlow(page)
  expect(asked.filter((url) => /CanvasScreen/.test(url))).not.toEqual([])
})

test('keeps the work when the canvas cannot be fetched, and offers another try', async ({ page }) => {
  await openSample(page)
  await page.route('**/canvas/CanvasScreen.tsx*', (route) => route.abort())
  await button(page, 'Flow').click()
  await expect(page.getByRole('alert').filter({ hasText: 'Flow could not be shown.' })).toBeVisible()
  await button(page, 'Back to Studio').click()
  await expect(artwork(page)).toBeVisible()
})

test('opens the present picture as connected nodes, without a step', async ({ page }) => {
  await openSample(page)
  await openFlow(page)
  expect(await names(page)).toContain('Photo')
  await expect(nodes(page).filter({ hasText: 'Style' })).toHaveCount(1)
  await expect(button(page, 'Undo')).toBeDisabled()
  // One panel to add from: the looks of the canvas, and none of Studio's beside it.
  await expect(page.getByRole('navigation', { name: 'Looks' })).toBeHidden()
  await expect(page.getByRole('navigation', { name: 'Nodes to add' }).getByRole('group', { name: 'Looks' })).toBeVisible()
})

test('shows a change of one mode in the other, and undoes across both', async ({ page }) => {
  await openSample(page)
  const before = await pixels(page)
  await openFlow(page)
  const count = await nodes(page).count()
  await add(page, 'effect vignette')
  await expect(nodes(page)).toHaveCount(count + 1)
  // The effect takes what the style gives, and gives the shown picture.
  await page.keyboard.press('Control+z')
  await expect(nodes(page)).toHaveCount(count)
  await page.keyboard.press('Control+Shift+z')
  await expect(nodes(page)).toHaveCount(count + 1)
  await button(page, 'Studio').click()
  await expect(artwork(page)).toHaveAttribute('aria-busy', 'false')
  await button(page, 'Undo').click()
  await openFlow(page)
  await expect(nodes(page)).toHaveCount(count)
  await button(page, 'Studio').click()
  await expect.poll(() => pixels(page)).toBe(before)
})

test('writes a node setting as one step, which Studio shows', async ({ page }) => {
  await openSample(page)
  await openFlow(page)
  await nodes(page).filter({ hasText: 'Style' }).getByRole('heading').click()
  const opacity = settings(page).getByRole('textbox', { name: 'Style opacity value' })
  await opacity.fill('40')
  await opacity.press('Enter')
  await button(page, 'Studio').click()
  await expect(page.getByRole('textbox', { name: 'Style opacity value' })).toHaveValue('40')
  await button(page, 'Undo').click()
  await expect(page.getByRole('textbox', { name: 'Style opacity value' })).toHaveValue('100')
})

test('keeps a canvas through a reload and a project, places and all', async ({ page }) => {
  await openSample(page)
  await openFlow(page)
  await add(page, 'styles halftone')
  await add(page, 'combine merge')
  const held = await names(page)
  const project = JSON.parse(String(await saveProject(page)))
  expect(project.version).toBe(5)
  await page.reload()
  await expect(artwork(page)).toBeVisible()
  await openFlow(page)
  expect(await names(page)).toEqual(held)
})

test('exports an export node as Studio exports the same picture', async ({ page }) => {
  await openSample(page)
  const download = async () => {
    const [file] = await Promise.all([page.waitForEvent('download'), button(page.getByRole('dialog'), 'Download').click()])
    return readFile(await file.path())
  }
  await openFlow(page)
  await add(page, 'results export')
  const out = nodes(page).filter({ hasText: 'Export' }).last()
  await button(page, 'Fit').click()
  await page.waitForTimeout(500)
  // Wired from the last effect, which gives the picture that Studio shows.
  const from = (await node(page, 'Effect Bloom').locator('.react-flow__handle[data-handleid="out"]').boundingBox())!
  const to = (await out.locator('.react-flow__handle[data-handleid="input"]').boundingBox())!
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 12 })
  await page.mouse.up()
  await out.getByRole('button', { name: 'Export', exact: true }).click()
  const own = await download()
  await page.keyboard.press('Escape')
  await button(page, 'Studio').click()
  await expect(artwork(page)).toHaveAttribute('aria-busy', 'false')
  await button(page, 'Export').click()
  const studio = await download()
  expect(own.equals(studio)).toBe(true)
})

test('has no serious accessibility problem in either theme', async ({ page }) => {
  // Colors that are still changing with the theme would be judged half-drawn.
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await openSample(page)
  await openFlow(page)
  await nodes(page).filter({ hasText: 'Style' }).getByRole('heading').click()
  expect(await seriousProblems(page)).toEqual([])
  await page.getByRole('button', { name: /theme/i }).click()
  await drawn(page)
  expect(await seriousProblems(page)).toEqual([])
})

test('sets the motion of a style node, and a loop length of its own for each result', async ({ page }) => {
  await openSample(page)
  await openFlow(page)
  await add(page, 'styles halftone')
  const project = async () => JSON.parse(String(await saveProject(page)))
  const style = (name: RegExp) => nodes(page).filter({ hasText: name }).getByRole('heading')
  await button(page, 'Fit').click()
  await style(/Style ASCII/).click()
  await settings(page).getByRole('tab', { name: 'Motion' }).click()
  const length = settings(page).getByRole('textbox', { name: 'Loop length value' })
  await length.fill('7')
  await length.press('Enter')
  await settings(page).getByRole('switch').first().click()
  const saved = await project()
  const styles = saved.canvas.graph.nodes.filter((each: { type: string }) => each.type === 'style')
  expect(styles.map((each: { seconds?: number }) => each.seconds)).toEqual([7, undefined])
  expect(styles[0].motion).toHaveLength(1)
  await button(page, 'Undo').click()
  expect((await project()).canvas.graph.nodes.find((each: { type: string }) => each.type === 'style').motion).toBeUndefined()
})

test('adds looks, saved ones too, from the one panel by click, drag and keyboard', async ({ page }) => {
  await openSample(page)
  await button(page, 'Save look').click()
  await page.getByRole('dialog').getByRole('textbox').fill('My own')
  await page.keyboard.press('Enter')
  await openFlow(page)
  const panel = page.getByRole('navigation', { name: 'Nodes to add' })
  const search = panel.getByRole('combobox')
  const count = () => nodes(page).count()
  let held = await count()
  const grew = async () => {
    await expect.poll(count).toBeGreaterThan(held)
    held = await count()
  }
  await search.fill('my own')
  await search.press('Enter')
  await grew()
  await panel.getByRole('option', { name: 'My own' }).click()
  await grew()
  await search.fill('styles halftone')
  const box = (await region(page).boundingBox())!
  await panel.getByRole('option').first().dragTo(region(page), { targetPosition: { x: box.width - 60, y: box.height - 60 } })
  await grew()
})

test('chooses the background picture of your own on the style node', async ({ page }) => {
  // A background is set behind the cut out person only.
  await page.addInitScript(() => localStorage.removeItem('portraitator-cutout'))
  await openSample(page)
  await openFlow(page)
  await nodes(page).filter({ hasText: 'Style' }).getByRole('heading').click()
  await settings(page).getByRole('tab', { name: 'Background' }).click()
  await settings(page).getByRole('combobox', { name: 'Mode', exact: true }).click()
  await page.getByRole('option', { name: 'Your picture' }).click()
  await expect(page.getByText('This look uses a background picture of your own.')).toHaveCount(0)
  const chooser = page.waitForEvent('filechooser')
  await button(settings(page), 'Choose picture').click()
  await (await chooser).setFiles('public/icons/icon-192.png')
  await expect(button(settings(page), 'Change picture')).toBeVisible()
  await button(page, 'Undo').click()
  await expect(button(settings(page), 'Choose picture')).toBeVisible()
})

test('keeps a texture over the portrait in the project and after a reload, and a link says it is left out', async ({ page }) => {
  await openSample(page)
  await openFlow(page)
  await add(page, 'combine merge')
  await add(page, 'pictures image')
  await button(page, 'Fit').click()
  await page.waitForTimeout(500)
  await nodes(page).filter({ hasText: 'Merge' }).getByRole('heading').click()
  // Chosen with the keys, as the list of the field before stays in the page while it closes.
  const wireFrom = async (port: string, source: string) => {
    const field = settings(page).getByRole('combobox', { name: `${port} from` })
    await field.press('Enter')
    await expect(page.locator('[data-slot="select-content"]:visible').getByRole('option', { name: source, exact: true })).toBeVisible()
    await page.keyboard.type(source)
    await page.keyboard.press('Enter')
    await expect(field).toContainText(source)
    await expect(page.locator('[data-slot="select-content"]:visible')).toHaveCount(0)
  }
  await wireFrom('Input 1', 'Effect Bloom')
  await wireFrom('Input 2', 'Image')
  // The merge that takes what was shown is shown in its place.
  await expect(nodes(page).filter({ hasText: 'Merge' })).toContainText('Shown')
  await nodes(page).filter({ hasText: 'Image' }).getByRole('heading').click()
  const chooser = page.waitForEvent('filechooser')
  await button(settings(page), 'Add a picture').click()
  await (await chooser).setFiles('public/icons/icon-192.png')
  await button(page, 'Studio').click()
  await expect(artwork(page)).toHaveAttribute('aria-busy', 'false')
  const drawnWith = await pixels(page)

  const project = JSON.parse(String(await saveProject(page)))
  expect(Object.values(project.pictures)).toHaveLength(1)

  await page.reload()
  await expect(artwork(page)).toHaveAttribute('aria-busy', 'false')
  await expect.poll(() => pixels(page)).toBe(drawnWith)

  await button(page, 'Share').click()
  await expect(page.getByRole('dialog')).toContainText('Your pictures on the canvas are not in it.')
  // On this computer the dialog gives the look itself, which a link carries after its hash.
  const look = await page.getByRole('dialog').getByRole('textbox', { name: 'Look', exact: true }).inputValue()
  const other = await page.context().browser()!.newPage()
  const failures: string[] = []
  other.on('pageerror', (error) => failures.push(error.message))
  await other.goto(new URL(`/#look=${Buffer.from(look).toString('base64url')}`, page.url()).href)
  await openFlow(other)
  await expect(nodes(other).filter({ hasText: 'Image' })).toContainText('Its picture is not here: choose it again.')
  expect(failures).toEqual([])
  await other.close()
})

/** The file kept for the picture of an image node, as text; `given` takes its place. */
const keptPicture = (page: Page, given?: string) =>
  page.evaluate(async (given) => {
    const asked = <T>(request: IDBRequest<T>) => new Promise<T>((resolve) => (request.onsuccess = () => resolve(request.result)))
    const store = (await asked(indexedDB.open('portraitator-work'))).transaction('work', 'readwrite').objectStore('work')
    const held = await asked<Record<string, { file: Blob }> | undefined>(store.get('pictures'))
    const [name, picture] = Object.entries(held ?? {})[0] ?? []
    if (!picture) return
    if (given !== undefined) store.put({ [name!]: { ...picture, file: new Blob([given], { type: 'image/png' }) } }, 'pictures')
    return given ?? picture.file.text()
  }, given)

test('keeps a picture that cannot be opened as its file, in kept work and in projects', async ({ page }) => {
  await openSample(page)
  await openFlow(page)
  await add(page, 'pictures image')
  const image = () => nodes(page).filter({ hasText: 'Image' })
  await button(page, 'Fit').click()
  await image().getByRole('heading').click()
  const chooser = page.waitForEvent('filechooser')
  await button(settings(page), 'Add a picture').click()
  await (await chooser).setFiles('public/icons/icon-192.png')
  await expect.poll(() => keptPicture(page)).toBeDefined()

  await keptPicture(page, 'not a picture')
  await page.reload()
  await expect(artwork(page)).toHaveAttribute('aria-busy', 'false')
  await openFlow(page)
  await expect(image()).toContainText('Its picture could not be opened')

  // A change writes the work again.
  await add(page, 'combine merge')
  await page.waitForTimeout(1000)
  expect(await keptPicture(page)).toBe('not a picture')
  const project = String(await saveProject(page))
  const url = `data:image/png;base64,${Buffer.from('not a picture').toString('base64')}`
  expect(Object.values(JSON.parse(project).pictures)).toEqual([url])

  await page.getByLabel('Project file').setInputFiles({ name: 'me.portraitator', mimeType: 'application/json', buffer: Buffer.from(project) })
  await expect(image()).toContainText('Its picture could not be opened')
  expect(Object.values(JSON.parse(String(await saveProject(page))).pictures)).toEqual([url])

  // The screen after a failure of the editor saves the kept work without it.
  await page.addInitScript(() => localStorage.setItem('portraitator-restore', '2'))
  await page.reload()
  const [file] = await Promise.all([page.waitForEvent('download'), button(page, 'Save it as a file').click()])
  expect(Object.values(JSON.parse(await readFile(await file.path(), 'utf8')).pictures)).toEqual([url])
})

for (const [kind, type, width, height] of [['a WebP', 'image/webp', 64, 64], ['a picture over 8192 pixels wide', 'image/jpeg', 9000, 64]] as const) {
  test(`saves kept work with ${kind} as a file that opens again with it`, async ({ page }) => {
    await openSample(page)
    await openFlow(page)
    await add(page, 'pictures image')
    await nodes(page).filter({ hasText: 'Image' }).getByRole('heading').click()
    const url = await page.evaluate(
      ([type, width, height]) => {
        const canvas = Object.assign(document.createElement('canvas'), { width, height })
        const context = canvas.getContext('2d')!
        context.fillStyle = '#c33'
        context.fillRect(0, 0, width, height)
        return canvas.toDataURL(type)
      },
      [type, width, height] as const,
    )
    const chooser = page.waitForEvent('filechooser')
    await button(settings(page), 'Add a picture').click()
    await (await chooser).setFiles({ name: 'paper', mimeType: type, buffer: Buffer.from(url.split(',')[1]!, 'base64') })
    await expect.poll(() => keptPicture(page)).toBeDefined()

    await page.addInitScript(() => localStorage.setItem('portraitator-restore', '2'))
    await page.reload()
    const [file] = await Promise.all([page.waitForEvent('download'), button(page, 'Save it as a file').click()])
    const saved = await readFile(await file.path())
    // Opened where there is no work yet, so that all that is seen comes from the file.
    const other = await (await page.context().browser()!.newContext({ viewport: page.viewportSize() })).newPage()
    await other.addInitScript(() => localStorage.setItem('portraitator-cutout', 'off'))
    await other.goto(new URL('/', page.url()).href)
    await expect(artwork(other)).toHaveAttribute('aria-busy', 'false')
    await button(other, 'Close').click()
    await other.getByLabel('Project file').setInputFiles({ name: 'me.portraitator', mimeType: 'application/json', buffer: saved })
    await button(other, 'Flow').click()
    const image = nodes(other).filter({ hasText: 'Image' })
    await expect(image.getByRole('img')).toBeVisible()
    await expect(image).not.toContainText('picture')
    await other.close()
  })
}

test('decodes only the pictures the canvas names, and decodes one again that undo brings back', async ({ page }) => {
  await openSample(page)
  await openFlow(page)
  await add(page, 'pictures image')
  const image = nodes(page).filter({ hasText: 'Image' })
  await button(page, 'Fit').click()
  await image.getByRole('heading').click()
  const shown = () => image.getByRole('img').evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL())
  const choose = async (button: string, color: string) => {
    const url = await page.evaluate((color) => {
      const canvas = Object.assign(document.createElement('canvas'), { width: 64, height: 64 })
      const context = canvas.getContext('2d')!
      context.fillStyle = color
      context.fillRect(0, 0, 64, 64)
      return canvas.toDataURL()
    }, color)
    const chooser = page.waitForEvent('filechooser')
    await settings(page).getByRole('button', { name: button }).click()
    await (await chooser).setFiles({ name: `${color}.png`, mimeType: 'image/png', buffer: Buffer.from(url.split(',')[1]!, 'base64') })
    await expect(image.getByRole('img')).toBeVisible()
    await drawn(page)
    await page.waitForTimeout(500)
    return shown()
  }
  const red = await choose('Add a picture', '#c22')
  await choose('Add a picture', '#22c')
  await expect.poll(shown).not.toBe(red)
  // Only the one in use is offered, and the other comes back with its step.
  await expect(settings(page).getByRole('group', { name: 'Picture', exact: true }).getByRole('button')).toHaveCount(1)
  await button(page, 'Undo').click()
  await expect.poll(shown).toBe(red)
})

test('lets go the earlier pixels of a picture when its project is opened again', async ({ page }) => {
  await openSample(page)
  await openFlow(page)
  await add(page, 'pictures image')
  await nodes(page).filter({ hasText: 'Image' }).focus()
  await page.keyboard.press('Enter')
  // A size that nothing else on the page has.
  const url = await page.evaluate(() => Object.assign(document.createElement('canvas'), { width: 777, height: 333 }).toDataURL())
  const chooser = page.waitForEvent('filechooser')
  await button(settings(page), 'Add a picture').click()
  await (await chooser).setFiles({ name: 'odd.png', mimeType: 'image/png', buffer: Buffer.from(url.split(',')[1]!, 'base64') })
  await expect(nodes(page).filter({ hasText: 'Image' }).getByRole('img')).toBeVisible()
  const project = await saveProject(page)
  const session = await page.context().newCDPSession(page)
  /** How many decodes of the picture the page still holds. */
  const held = async () => {
    await session.send('HeapProfiler.collectGarbage')
    const { result } = await session.send('Runtime.evaluate', { expression: 'ImageData.prototype' })
    const { objects } = await session.send('Runtime.queryObjects', { prototypeObjectId: result.objectId! })
    const counted = await session.send('Runtime.callFunctionOn', {
      objectId: objects.objectId!,
      functionDeclaration: 'function () { return this.filter((each) => each.width === 777 && each.height === 333).length }',
      returnByValue: true,
    })
    await session.send('Runtime.releaseObject', { objectId: objects.objectId! })
    return counted.result.value as number
  }
  for (let again = 0; again < 7; again++) {
    await page.getByLabel('Project file').setInputFiles({ name: 'odd.portraitator', mimeType: 'application/json', buffer: project })
    await expect(artwork(page).or(region(page))).toBeVisible()
    await page.waitForTimeout(1500)
  }
  // The one in use, and what the renders before this one still hold; not one for each time.
  await expect.poll(held).toBeLessThanOrEqual(3)
})

test('decodes kept pictures one at a time, and comes to the recovery screen where that ends a start twice', async ({ page }) => {
  await openSample(page)
  await openFlow(page)
  for (const name of ['Image', 'Image 2']) {
    await add(page, 'pictures image')
    await button(page, 'Fit').click()
    await node(page, name).getByRole('heading').click()
    const chooser = page.waitForEvent('filechooser')
    await button(settings(page), 'Add a picture').click()
    await (await chooser).setFiles('public/icons/icon-192.png')
    await expect(node(page, name).getByRole('img')).toBeVisible()
  }
  await page.waitForTimeout(2000)
  // A decode that does not come back, as in a tab that dies at it.
  await page.addInitScript(() => {
    const post = Worker.prototype.postMessage
    Worker.prototype.postMessage = function (this: Worker, message: unknown) {
      if (!(message instanceof Blob)) return post.call(this, message)
      Object.assign(window, { asked: ((window as unknown as { asked?: number }).asked ?? 0) + 1 })
    }
  })
  const asked = () => page.evaluate(() => (window as unknown as { asked?: number }).asked)
  for (let start = 0; start < 2; start++) {
    await page.reload()
    await expect.poll(asked).toBe(1)
    await page.waitForTimeout(1000)
    expect(await asked()).toBe(1)
  }
  await page.reload()
  await expect(page.getByRole('heading', { name: 'The editor failed twice with your work' })).toBeVisible()
  expect(await asked()).toBeUndefined()
})

/** Two merged pictures, each at an export node; the background of `first` is see-through. */
const twoOutputs = {
  version: 3,
  nodes: [
    { id: 'photo', type: 'photo' },
    { id: 'a', type: 'style', input: 'photo', style: { id: 'ascii' }, backdrop: 'transparent' },
    { id: 'h', type: 'style', input: 'photo', style: { id: 'halftone' }, backdrop: 'transparent' },
    { id: 'm', type: 'merge', inputs: [{ from: 'a' }, { from: 'h', opacity: 0.5 }] },
    { id: 'first', type: 'export', input: 'm' },
    { id: 'second', type: 'export', input: 'a' },
  ],
  output: 'm',
}

async function openGraph(page: Page, graph: object) {
  await openSample(page)
  await openFlow(page)
  await page.evaluate((hash) => void (location.hash = hash), `look=${Buffer.from(JSON.stringify(graph)).toString('base64url')}`)
  await expect(nodes(page)).toHaveCount((graph as typeof twoOutputs).nodes.length)
  await drawn(page)
  await button(page, 'Fit').click()
}

test('exports every export node at once, each as it exports alone, and says how many downloads started', async ({ page }) => {
  await openGraph(page, twoOutputs)
  const dialog = page.getByRole('dialog')
  const files: { name: string; data: Buffer }[] = []
  page.on('download', async (file) => files.push({ name: file.suggestedFilename(), data: await readFile(await file.path()) }))
  const exportAt = (index: number) => nodes(page).filter({ hasText: 'Export' }).nth(index).getByRole('button', { name: 'Export', exact: true }).click()
  for (const index of [0, 1]) {
    await exportAt(index)
    await button(dialog, 'Download').click()
    await expect.poll(() => files.length).toBe(index + 1)
    await page.keyboard.press('Escape')
  }
  expect(files[0]!.data.equals(files[1]!.data)).toBe(false)
  await exportAt(0)
  await button(dialog, 'All outputs').click()
  await button(dialog, 'Download').click()
  await expect.poll(() => files.length).toBe(4)
  const [first, second, ...all] = files
  expect(new Set(all.map(({ name }) => name)).size).toBe(2)
  expect(all.map(({ data }) => data.toString('base64')).sort()).toEqual([first!, second!].map(({ data }) => data.toString('base64')).sort())
  await expect(page.locator('[data-sonner-toast]').filter({ hasText: 'Started 2 downloads. Allow several downloads if your browser asks.' })).toBeVisible()
})

test('tells what each output loses in SVG, and what color fills a see-through picture in JPG', async ({ page }) => {
  await openGraph(page, twoOutputs)
  const dialog = page.getByRole('dialog')
  // The export node of the merge, which stands furthest to the right.
  await nodes(page).filter({ hasText: 'Export' }).last().getByRole('button', { name: 'Export', exact: true }).click()
  await dialog.getByRole('button', { name: 'JPG', exact: true }).click()
  await expect(dialog).toContainText("JPG has no transparency, so the transparent background is filled with the first side's background color.")
  await button(dialog, 'All outputs').click()
  await expect(dialog).not.toContainText(/branch/i)
  await dialog.getByRole('button', { name: 'SVG', exact: true }).click()
  await expect(dialog).toContainText(/Output 1: Side \d \(Halftone[^)]*\) has no SVG form and is left out\./)
  await expect(dialog).not.toContainText(/Output 2: Side/)
})

test('says that a reset of one style among several resets the adjustments of all', async ({ page }) => {
  await openGraph(page, twoOutputs)
  await button(page, 'Main menu').click()
  await expect(page.getByRole('menuitem', { name: /^Reset Style .+, and the adjustments of all$/ })).toBeVisible()
})

test('says by the picture and in the export dialog that a picture of yours is missing', async ({ page }) => {
  await openGraph(page, {
    version: 3,
    nodes: [
      { id: 'photo', type: 'photo' },
      { id: 'a', type: 'style', input: 'photo', style: { id: 'ascii' } },
      { id: 'paper', type: 'image', picture: 'gone', fit: 'cover', x: 0.5, y: 0.5, size: 1 },
      { id: 'm', type: 'merge', inputs: [{ from: 'a' }, { from: 'paper', blend: 'multiply' }] },
    ],
    output: 'm',
  })
  await button(page, 'Studio').click()
  const note = 'A picture of yours is missing here, so this is drawn without it.'
  await expect(page.getByRole('status').filter({ hasText: note })).toBeVisible()
  await button(page, 'Export').click()
  await expect(page.getByRole('dialog')).toContainText(note)
})

test('switches an effect off and on at its node, by pointer and by key, each one step', async ({ page }) => {
  await openSample(page)
  await openFlow(page)
  const bloom = node(page, 'Effect Bloom')
  const on = bloom.getByRole('switch', { name: 'Effect Bloom on' })
  const shown = () => bloom.getByRole('img').evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL())
  const lit = await shown()
  await on.click()
  await expect(on).not.toBeChecked()
  await drawn(page)
  await expect.poll(shown).not.toBe(lit)
  const dark = await shown()
  await button(page, 'Undo').click()
  await expect(on).toBeChecked()
  await expect.poll(shown).toBe(lit)
  await on.press('Space')
  await expect(on).not.toBeChecked()
  await expect.poll(shown).toBe(dark)

  // Its settings stay, in Studio and after a reload.
  await bloom.getByRole('heading').click()
  await expect(settings(page).getByRole('switch', { name: 'On' })).not.toBeChecked()
  await expect(settings(page).getByRole('slider').first()).toBeVisible()
  const project = JSON.parse(String(await saveProject(page)))
  expect(project.bypassed.map(({ id }: { id: string }) => id)).toEqual(['bloom'])
  await page.waitForTimeout(1000)
  await page.reload()
  await expect(artwork(page)).toHaveAttribute('aria-busy', 'false')
  await openFlow(page)
  await expect(on).not.toBeChecked()
  await on.click()
  await expect.poll(shown).toBe(lit)
})

test('shows a picture beside each style and look in the Add panel, drawn when it is scrolled to, with favorites and saved looks', async ({ page }) => {
  await openSample(page)
  await page.getByRole('button', { name: 'Save look' }).click()
  await page.getByRole('textbox', { name: 'Name' }).fill('Mine')
  await button(page, 'Save').click()
  await page.getByRole('button', { name: /^Favorite / }).first().click()
  await openFlow(page)
  const panel = page.getByRole('navigation', { name: 'Nodes to add' })
  const drawnOnes = panel.locator('canvas[data-thumbnail]')
  await expect(panel.getByRole('group', { name: 'Favorites' }).getByRole('option')).toHaveCount(1)
  await expect(panel.getByRole('group', { name: 'Favorites' }).locator('canvas[data-thumbnail]')).toHaveCount(1)
  await expect(panel.getByRole('group', { name: 'Saved looks' }).getByRole('option', { name: 'Mine' }).locator('canvas')).toBeVisible()
  expect(await drawnOnes.count()).toBeLessThan(20)
  await panel.getByRole('combobox').fill('halftone dots')
  await expect(panel.getByRole('option', { name: 'Halftone dots', exact: true }).locator('canvas')).toBeVisible()
  await page.screenshot({ path: `${process.env.TMPDIR}/flow-joined/add-panel-search.png` })
  await panel.getByRole('combobox').fill('')
  await panel.getByRole('listbox').evaluate((list) => (list.scrollTop = 0))
  await panel.getByRole('group', { name: 'Favorites' }).scrollIntoViewIfNeeded()
  await panel.getByRole('group', { name: 'Styles, Characters' }).scrollIntoViewIfNeeded()
  await expect(panel.getByRole('option', { name: 'ASCII', exact: true }).locator('canvas')).toBeVisible()
  await expect(panel.getByRole('option', { name: 'Edge ASCII', exact: true }).locator('canvas')).toBeVisible()
  await panel.getByRole('listbox').evaluate((list) => (list.scrollTop = list.querySelector('[aria-label="Favorites"]')!.getBoundingClientRect().top - list.getBoundingClientRect().top + list.scrollTop))
  await page.waitForTimeout(1500)
  await page.screenshot({ path: `${process.env.TMPDIR}/flow-joined/add-panel.png` })
})

test('says on a Mask node that the photo is not cut out, and cuts it out from there', async ({ page }) => {
  await openSample(page)
  await openFlow(page)
  await button(page, 'Two styles, split at the person').click()
  const mask = nodes(page).filter({ hasText: 'Mask' }).filter({ hasText: 'this mask' })
  await expect(mask.getByRole('status')).toContainText('The photo is not cut out')
  await page.waitForTimeout(800)
  await drawn(page)
  await page.screenshot({ path: `${process.env.TMPDIR}/flow-joined/example-split-uncut.png` })
  await mask.getByRole('button', { name: 'Cut out the person' }).click()
  await expect(page.getByRole('button', { name: 'Cut out the person' })).toHaveCount(0)
  await expect(page.getByText(/this mask covers|Cutting out the person/)).toHaveCount(0, { timeout: 60_000 })
  await drawn(page)
  await page.screenshot({ path: `${process.env.TMPDIR}/flow-joined/example-split-cut.png` })
})

test('starts from each of three examples, each one step', async ({ page }) => {
  await openSample(page)
  await openFlow(page)
  const held = await names(page)
  const group = page.getByRole('group', { name: 'Examples' })
  for (const [name, node] of [
    ['Two styles, split at the person', 'Merge'],
    ['Paper texture over a portrait', 'Image'],
    ['A style on a style', 'Style ASCII'],
  ] as const) {
    await group.getByRole('button', { name }).click()
    await expect(nodes(page).filter({ hasText: node })).not.toHaveCount(0)
    await drawn(page)
    await page.waitForTimeout(800)
    await page.screenshot({ path: `${process.env.TMPDIR}/flow-joined/example-${name.toLowerCase().replace(/[^a-z]+/g, '-')}.png` })
    // The toast that says so has an Undo of its own.
    await button(page.getByRole('toolbar', { name: 'Tools' }), 'Undo').click()
    await expect.poll(() => names(page)).toEqual(held)
  }
})

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

  test('opens at a size that is read, on the shown node, and shows all of it on Fit', async ({ page }) => {
    await openSample(page)
    await openFlow(page)
    const zoom = () => page.locator('.react-flow__viewport').evaluate((view) => new DOMMatrix(getComputedStyle(view).transform).a)
    await expect.poll(zoom).toBe(0.8)
    const pane = (await page.locator('.react-flow').boundingBox())!
    const shown = (await nodes(page).filter({ hasText: 'Shown' }).boundingBox())!
    expect(Math.abs(shown.x + shown.width / 2 - (pane.x + pane.width / 2))).toBeLessThan(2)
    await page.screenshot({ path: `${process.env.TMPDIR}/flow-joined/flow-390-first.png` })
    await button(page, 'Fit').tap()
    await expect.poll(zoom).toBeLessThan(0.8)
    for (const card of await nodes(page).all()) {
      const { x, width } = (await card.boundingBox())!
      expect(x >= 0 && x + width <= 390).toBe(true)
    }
  })

  test('builds two styles into a merge by touch, with settings in a sheet', async ({ page }) => {
    await openSample(page)
    await openFlow(page)
    const count = await nodes(page).count()
    const addByTouch = async (search: string) => {
      await button(page, 'Add node').tap()
      const dialog = page.getByRole('dialog')
      await dialog.getByRole('combobox').fill(search)
      await dialog.getByRole('option').first().tap()
      await expect(dialog).toHaveCount(0)
    }
    await addByTouch('styles halftone')
    await addByTouch('combine merge')
    await expect(nodes(page)).toHaveCount(count + 2)
    await expect(settings(page)).toBeVisible()
    await page.screenshot({ path: `${process.env.TMPDIR}/flow-joined/flow-390-sheet.png` })
    await settings(page).getByRole('combobox', { name: 'Input 1 from' }).tap()
    await page.locator('[data-slot="select-item"]').filter({ hasText: 'Halftone' }).tap()
    await expect(settings(page).getByRole('combobox', { name: 'Input 1 from' })).toContainText('Halftone')
    // The list is hidden once it has faded out.
    await expect(page.locator('[data-slot="select-content"]')).toBeHidden()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
    expect(await seriousProblems(page)).toEqual([])
    await button(page, 'Close settings').tap()
    await expect(settings(page)).toHaveCount(0)
    await button(page, 'Studio').tap()
    await expect(artwork(page)).toBeVisible()
  })
})

test('takes screenshots of Flow at three widths in both themes', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await openSample(page)
  await openFlow(page)
  for (const theme of ['dark', 'light']) {
    for (const [width, height] of [[1440, 900], [1024, 768], [390, 844]] as const) {
      await page.setViewportSize({ width, height })
      await drawn(page)
      await button(page, 'Fit').click()
      await page.waitForTimeout(800)
      await page.screenshot({ path: `${process.env.TMPDIR}/flow-joined/flow-${width}-${theme}.png` })
    }
    if (theme === 'dark') {
      await page.setViewportSize({ width: 1440, height: 900 })
      await page.getByRole('button', { name: 'Switch to light theme' }).click()
    }
  }
})

test('keeps a picture that states too many pixels as its file, and never decodes it', async ({ page }) => {
  await openSample(page)
  await openFlow(page)
  await add(page, 'pictures image')
  await nodes(page).filter({ hasText: 'Image' }).focus()
  await page.keyboard.press('Enter')
  const chooser = page.waitForEvent('filechooser')
  await button(settings(page), 'Add a picture').click()
  await (await chooser).setFiles('public/icons/icon-192.png')
  await expect(nodes(page).filter({ hasText: 'Image' }).getByRole('img')).toBeVisible()
  const saved = JSON.parse(String(await saveProject(page)))
  // A header that states 30000 pixels square, with nothing behind it.
  const header = Buffer.alloc(33)
  header.write('\x89PNG\r\n\x1a\n', 'latin1')
  header.write('IHDR', 12, 'latin1')
  header.writeUInt32BE(30_000, 16)
  header.writeUInt32BE(30_000, 20)
  const claimed = `data:image/png;base64,${header.toString('base64')}`
  const [name] = Object.keys(saved.pictures)
  const hostile = { ...saved, picture: claimed, pictures: { [name!]: claimed } }
  await page.getByLabel('Project file').setInputFiles({ name: 'hostile.portraitator', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(hostile)) })
  await expect(page.getByText('The background picture of this project could not be opened. Saving the project again leaves it out.')).toBeVisible()
  const refused = nodes(page).filter({ hasText: 'Image' })
  await expect(refused).toContainText('Its picture could not be opened')
  // Kept work reads it again at the next start, and refuses it the same way.
  await page.waitForTimeout(2000)
  await page.reload()
  await expect(artwork(page)).toHaveAttribute('aria-busy', 'false')
  await openFlow(page)
  await expect(refused).toContainText('Its picture could not be opened')
  expect(JSON.parse(String(await saveProject(page))).pictures[name!]).toBe(claimed)
})
