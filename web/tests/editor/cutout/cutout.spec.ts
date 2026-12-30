import AxeBuilder from '@axe-core/playwright'
import { expect as baseExpect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

// The model and software WebGL both take their time.
const expect = baseExpect.configure({ timeout: 90_000 })

const portrait = fileURLToPath(new URL('../../../public/samples/grey-studio.jpg', import.meta.url))
/** A picture of another size than the sample the editor opens on. */
const otherSize = fileURLToPath(new URL('../../../public/samples/studio-suit.jpg', import.meta.url))
const model = fileURLToPath(new URL('../../../public/models/modnet-fp16-fa2fa546.onnx', import.meta.url))
const modelUrl = '**/models/modnet-fp16-*.onnx'

const artwork = (page: Page) => page.getByTestId('artwork')
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
/** The heading of the settings, which is the name of the chosen look. */
const lookName = (page: Page) => page.getByRole('complementary').getByRole('heading', { level: 2 })
const status = (page: Page) => page.getByTestId('cutout-status')
const looks = (page: Page) => page.getByRole('radiogroup', { name: 'Looks' }).getByRole('radio')
const cutOut = (page: Page) => page.getByRole('switch', { name: 'Cut out person' })

/** The color of the top left corner of the artwork, where the portraits have their backdrop. */
const corner = (page: Page) =>
  artwork(page).evaluate((canvas: HTMLCanvasElement) => [...canvas.getContext('2d')!.getImageData(2, 2, 1, 1).data])

const pixels = (page: Page) => artwork(page).evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL())

/** The teal ground of Poster sticker, which shows only once the person is cut out. */
const teal = (page: Page) =>
  expect
    .poll(async () => {
      const [red, green, blue] = await corner(page)
      return red! < 90 && green! > 160 && blue! > 140
    })
    .toBe(true)

async function openFile(page: Page) {
  await page.getByLabel('Photo file').setInputFiles(portrait)
  await expect(artwork(page)).toBeVisible()
}

/** Shows one section of the settings. */
const section = (page: Page, name: string) => page.getByRole('tab', { name: new RegExp(`^${name}`) }).click()

/** The sample the editor opens on, cut out. */
async function opened(page: Page) {
  await page.goto('/')
  await teal(page)
}

async function choose(page: Page, field: string, option: string) {
  await page.getByRole('combobox', { name: field, exact: true }).click()
  await page.getByRole('option', { name: option, exact: true }).click()
}

/** The settings of the background, which the line in Style opens. */
const background = async (page: Page) => {
  await section(page, 'Style')
  await page.getByRole('button', { name: /^Background/ }).click()
}

test('shows the first screen cut out without asking for the model', async ({ page }) => {
  const asked: string[] = []
  page.on('request', (request) => request.url().endsWith('.onnx') && request.url().includes('modnet') && asked.push(request.url()))
  await page.goto('/')
  await expect(lookName(page)).toHaveText('Poster sticker')
  await expect(looks(page)).toHaveCount(53)
  await expect(page.locator('[data-thumbnail="look:a-colorblocks"]')).toBeAttached()
  // Color block ASCII leaves the ground around the person in its own color.
  const ground = () =>
    page
      .locator('[data-thumbnail="look:a-colorblocks"]')
      .evaluate((canvas: HTMLCanvasElement) => [...canvas.getContext('2d')!.getImageData(canvas.width - 3, 3, 1, 1).data])
  await expect.poll(ground).toEqual([16, 16, 20, 255])
  await teal(page)
  expect(asked).toEqual([])
})

/** Holds the model back until released, so that the editor can be watched before the cutout. */
async function holdModel(page: Page) {
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  await page.route(modelUrl, async (route) => {
    await held
    await route.continue()
  })
  return release
}

const original = (page: Page) => page.getByTestId('original')

test('cuts out an opened photo by itself and shows the photo meanwhile', async ({ page }) => {
  const release = await holdModel(page)
  const posted: string[] = []
  page.on('request', (request) => request.method() !== 'GET' && posted.push(request.url()))
  await page.goto('/')
  await page.getByLabel('Photo file').setInputFiles(portrait)
  await expect(original(page)).toBeVisible()
  await expect(artwork(page)).toBeHidden()
  await expect(status(page)).toContainText('Cutting out the person…')
  await expect(lookName(page)).toHaveText('Poster sticker')
  await expect(looks(page)).toHaveCount(53)
  await background(page)
  await expect(page.getByRole('combobox', { name: 'Mode', exact: true })).toBeDisabled()
  release()
  await expect(artwork(page)).toBeVisible()
  await expect(original(page)).toBeHidden()
  await teal(page)
  await expect(status(page)).toHaveCount(0)
  await expect(page.getByRole('status').filter({ hasText: 'Cutout ready' })).toHaveCount(1)
  await choose(page, 'Mode', 'Transparent')
  await expect.poll(async () => (await corner(page))[3]).toBe(0)
  expect(posted).toEqual([])
})

for (const [how, act] of [
  ['a look is picked', (page: Page) => page.getByRole('radio', { name: 'Classic ASCII', exact: true }).click()],
  [
    'a setting is changed',
    async (page: Page) => {
      await section(page, 'Colors')
      await page.getByRole('radio', { name: 'Pink', exact: true }).click()
    },
  ],
  ['the cutout is cancelled', (page: Page) => status(page).getByRole('button', { name: 'Cancel' }).click()],
] as const) {
  test(`styles the whole photo when ${how} before the cutout is ready`, async ({ page }) => {
    await holdModel(page)
    await page.goto('/')
    await page.getByLabel('Photo file').setInputFiles(portrait)
    await expect(original(page)).toBeVisible()
    await act(page)
    await expect(artwork(page)).toBeVisible()
    await expect(original(page)).toBeHidden()
  })
}

test('offers to try again when the model cannot be downloaded', async ({ page }) => {
  await page.route(modelUrl, (route) => route.abort())
  await page.goto('/')
  await openFile(page)
  await expect(status(page)).toContainText('The model could not be downloaded.')
  await expect(artwork(page)).toBeVisible()
  await page.unroute(modelUrl)
  await status(page).getByRole('button', { name: 'Try again' }).click()
  await teal(page)
})

test('shows the whole photo when the cutout is off, and remembers that', async ({ page }) => {
  await opened(page)
  await section(page, 'Cutout')
  await cutOut(page).click()
  await background(page)
  await expect(page.getByRole('combobox', { name: 'Mode', exact: true })).toBeDisabled()
  await expect(looks(page)).toHaveCount(48)
  await page.reload()
  // The work comes back with the look it had.
  await expect(lookName(page)).toHaveText('Poster sticker')
  await openFile(page)
  await section(page, 'Cutout')
  await expect(cutOut(page)).not.toBeChecked()
  await expect(status(page)).toHaveCount(0)
})

test('brushes the cutout, and takes a stroke back with Undo', async ({ page }) => {
  await opened(page)
  const before = await pixels(page)
  await section(page, 'Cutout')
  await button(page, 'Refine edges').click()
  const brush = page.getByTestId('brush')
  const box = (await brush.boundingBox())!
  await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.6)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.6, { steps: 8 })
  await page.mouse.up()
  await expect.poll(() => pixels(page)).not.toBe(before)
  await button(page, 'Done').click()
  await expect(brush).toHaveCount(0)
  await button(page, 'Undo').click()
  await expect.poll(() => pixels(page)).toBe(before)
})

/** Keeps brush strokes on their way to the worker that paints them; `release(count)` lets that many go on. */
const holdPainting = (page: Page) =>
  page.evaluate(() => {
    const held: (() => void)[] = []
    const post = Worker.prototype.postMessage
    Worker.prototype.postMessage = function (this: Worker, message: { strokes?: unknown }, options?: StructuredSerializeOptions) {
      const send = () => post.call(this, message, options)
      if (!message.strokes) return send()
      held.push(send)
    } as typeof post
    Object.assign(window, { release: (count: number) => held.splice(0, count).forEach((send) => send()) })
  })

const release = (page: Page, count = 1) =>
  page.evaluate((count) => (window as unknown as { release(count: number): void }).release(count), count)

/** Brushes a line across the lower part of the artwork, which is where the person is. */
async function brushAcross(page: Page, size?: 'End') {
  await section(page, 'Cutout')
  await button(page, 'Refine edges').click()
  await button(page, 'Erase').click()
  if (size) await page.getByRole('slider', { name: 'Brush size' }).press(size)
  const box = (await page.getByTestId('brush').boundingBox())!
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.6)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.6, { steps: 8 })
  await page.mouse.up()
}

test('drops a painting of strokes over a photo that another has taken the place of', async ({ page }) => {
  await opened(page)
  await holdPainting(page)
  await brushAcross(page)
  await button(page, 'Done').click()
  await button(page, 'Samples').click()
  await button(page, 'Sample portrait: Man with glasses').click()
  await expect(page.getByRole('group', { name: 'Canvas, Grey studio' })).toBeVisible()
  await expect(artwork(page)).toHaveAttribute('aria-busy', 'false')
  await teal(page)
  await brushAcross(page)
  await page.mouse.move(0, 0)
  const before = await pixels(page)
  await release(page)
  await page.waitForTimeout(1000)
  expect(await pixels(page)).toBe(before)
  await release(page)
  await expect.poll(() => pixels(page)).not.toBe(before)
})

test('fits to the subject as brushed, however early it is asked for', async ({ page }) => {
  await opened(page)
  await section(page, 'Crop')
  await choose(page, 'Aspect ratio', 'Square, 1:1')
  await expect.poll(() => shape(page)).toBeCloseTo(1, 1)
  await holdPainting(page)
  await brushAcross(page, 'End')
  // The upper part of the person goes too, which moves where the subject is.
  const box = (await page.getByTestId('brush').boundingBox())!
  for (const height of [0.1, 0.25, 0.4]) {
    await page.mouse.move(box.x, box.y + box.height * height)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width, box.y + box.height * height, { steps: 8 })
    await page.mouse.up()
  }
  await button(page, 'Done').click()
  await section(page, 'Crop')
  await button(page, 'Fit to subject').click()
  // A search from the mask before the stroke would have framed the picture by now.
  await page.waitForTimeout(1000)
  // The strokes are painted one request after another, each held as it is sent.
  for (let request = 0; request < 4; request++) {
    await release(page)
    await page.waitForTimeout(500)
  }
  await expect(artwork(page)).toHaveAttribute('aria-busy', 'false')
  await page.waitForTimeout(1000)
  const early = await pixels(page)
  await button(page, 'Undo').click()
  await expect.poll(() => pixels(page)).not.toBe(early)
  await button(page, 'Fit to subject').click()
  await expect.poll(() => pixels(page)).toBe(early)
})

test('gives up the painting worker once another photo is shown', async ({ page }) => {
  await opened(page)
  await page.evaluate(() => {
    const post = Worker.prototype.postMessage
    const end = Worker.prototype.terminate
    Worker.prototype.postMessage = function (this: Worker, message: { strokes?: unknown }, options?: StructuredSerializeOptions) {
      if (message.strokes) Object.assign(window, { painter: this })
      return post.call(this, message, options)
    } as typeof post
    Worker.prototype.terminate = function (this: Worker) {
      if (this === (window as unknown as { painter?: Worker }).painter) Object.assign(window, { ended: true })
      return end.call(this)
    }
  })
  await brushAcross(page)
  await page.waitForFunction(() => 'painter' in window)
  await button(page, 'Done').click()
  await button(page, 'Samples').click()
  await button(page, 'Sample portrait: Man with glasses').click()
  await expect(page.getByRole('group', { name: 'Canvas, Grey studio' })).toBeVisible()
  await page.waitForFunction(() => 'ended' in window)
})

test('makes an export with the strokes on it, however early it is asked for', async ({ page }) => {
  const files = downloads(page)
  await opened(page)
  await holdPainting(page)
  await brushAcross(page)
  await button(page, 'Done').click()
  await exporting(page)
  await release(page)
  await expect(button(page, 'Download')).toBeEnabled()
  await button(page, 'Download').click()
  await expect.poll(() => files.length).toBe(2)
  const [early, late] = await Promise.all(files)
  expect(early!.equals(late!)).toBe(true)
})

const pending = (page: Page) => page.getByTestId('pending-stroke')

/** Holds back both the painting of strokes and the drawing of the artwork, each let go on its own. */
const holdBoth = (page: Page) =>
  page.evaluate(() => {
    const painting: (() => void)[] = []
    let drawing: (() => void)[] | undefined = []
    const post = Worker.prototype.postMessage
    Worker.prototype.postMessage = function (this: Worker, message: { strokes?: unknown; type?: string; channel?: string }, options?: StructuredSerializeOptions) {
      const send = () => post.call(this, message, options)
      if (message.strokes) return void painting.push(send)
      if (drawing && message.type === 'draw' && message.channel === 'preview') return void drawing.push(send)
      return send()
    } as typeof post
    Object.assign(window, {
      paint: () => painting.splice(0).forEach((send) => send()),
      draw: () => {
        drawing!.forEach((send) => send())
        drawing = undefined
      },
    })
  })

const go = (page: Page, what: 'paint' | 'draw') => page.evaluate((what) => (window as unknown as Record<string, () => void>)[what]!(), what)

async function strokeAt(page: Page, height: number) {
  const box = (await page.getByTestId('brush').boundingBox())!
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * height)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.7, box.y + box.height * height, { steps: 8 })
  await page.mouse.up()
}

test('keeps released strokes on screen until the artwork shows them', async ({ page }) => {
  await opened(page)
  await holdBoth(page)
  const before = await pixels(page)
  await brushAcross(page)
  await strokeAt(page, 0.4)
  await expect(pending(page)).toHaveCount(2)
  // Also once the brush is put away.
  await button(page, 'Done').click()
  for (let request = 0; request < 2; request++) {
    await go(page, 'paint')
    await page.waitForTimeout(500)
  }
  await expect(pending(page)).toHaveCount(2)
  expect(await pixels(page)).toBe(before)
  await go(page, 'draw')
  await expect(pending(page)).toHaveCount(0)
  expect(await pixels(page)).not.toBe(before)
})

test('takes a released stroke away when it is undone or its photo is left', async ({ page }) => {
  await opened(page)
  await holdBoth(page)
  await brushAcross(page)
  await expect(pending(page)).toHaveCount(1)
  await button(page, 'Undo').click()
  await expect(pending(page)).toHaveCount(0)
  await strokeAt(page, 0.4)
  await expect(pending(page)).toHaveCount(1)
  await button(page, 'Done').click()
  await button(page, 'Samples').click()
  await button(page, 'Sample portrait: Man with glasses').click()
  await expect(pending(page)).toHaveCount(0)
})

test('takes a released stroke away, and says so, when it cannot be painted', async ({ page }) => {
  await opened(page)
  await page.evaluate(() => {
    const post = Worker.prototype.postMessage
    Worker.prototype.postMessage = function (this: Worker, message: { strokes?: unknown }, options?: StructuredSerializeOptions) {
      if (message.strokes) throw new Error('Out of memory.')
      return post.call(this, message, options)
    } as typeof post
  })
  await brushAcross(page)
  await expect(page.getByText('The brush strokes could not be applied.')).toBeVisible()
  await expect(pending(page)).toHaveCount(0)
})

const shape = (page: Page) => artwork(page).evaluate((canvas: HTMLCanvasElement) => canvas.width / canvas.height)

test('frames the portrait by face and by subject', async ({ page }) => {
  await opened(page)
  await section(page, 'Crop')

  await choose(page, 'Aspect ratio', 'Square, 1:1')
  await expect.poll(() => shape(page)).toBeCloseTo(1, 1)
  const centered = await pixels(page)
  await button(page, 'Fit to face').click()
  await expect.poll(() => pixels(page)).not.toBe(centered)
  const zoom = page.getByRole('textbox', { name: 'Zoom value' })
  await expect(zoom).not.toHaveValue('100')
  await button(page, 'Fit to subject').click()
  await expect.poll(() => shape(page)).toBeCloseTo(1, 1)

  await choose(page, 'Aspect ratio', 'Original')
  await expect(zoom).toHaveValue('100')
  await expect.poll(() => shape(page)).toBeCloseTo(1.5, 1)
})

test('does not fit the crop to what was turned while the subject was looked for', async ({ page }) => {
  await opened(page)
  await section(page, 'Crop')
  await choose(page, 'Aspect ratio', 'Square, 1:1')
  const zoom = page.getByRole('textbox', { name: 'Zoom value' })
  // The search gives the page a turn by a timer with no delay. Those are held until released.
  await page.evaluate(() => {
    const later = window.setTimeout.bind(window)
    const held: TimerHandler[] = []
    window.setTimeout = ((call: TimerHandler, delay?: number, ...rest: unknown[]) =>
      delay === undefined ? held.push(call) : later(call, delay, ...rest)) as typeof window.setTimeout
    Object.assign(window, {
      held,
      release: () => {
        window.setTimeout = later
        held.splice(0).forEach((call) => (call as () => void)())
      },
    })
  })
  await button(page, 'Fit to subject').click()
  await expect.poll(() => page.evaluate(() => (window as unknown as { held: unknown[] }).held.length)).toBeGreaterThan(0)
  await button(page, 'Rotate right').click()
  await page.evaluate(() => (window as unknown as { release(): void }).release())
  await page.waitForTimeout(1000)
  await expect(zoom).toHaveValue('100')
  // Asked again, it does move the crop.
  await button(page, 'Fit to subject').click()
  await expect(zoom).not.toHaveValue('100')
})

test('moves and sizes the crop on the stage, as one step, and cancels it', async ({ page }) => {
  await opened(page)
  const whole = await pixels(page)
  const open = () => page.getByRole('toolbar', { name: 'Tools' }).getByRole('button', { name: 'Crop' }).click()

  await open()
  const corner = button(page, 'Resize from the bottom right')
  const at = (await corner.boundingBox())!
  await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2)
  await page.mouse.down()
  await page.mouse.move(at.x - 200, at.y - 60, { steps: 6 })
  await page.mouse.up()
  const frame = page.getByRole('group', { name: 'Crop frame' })
  await frame.press('Shift+ArrowRight')
  await button(page, 'Done').click()
  await expect(frame).toHaveCount(0)
  await expect.poll(() => pixels(page)).not.toBe(whole)
  const cropped = await pixels(page)

  await open()
  await button(page, 'Resize from the left').press('Shift+ArrowRight')
  await page.keyboard.press('Escape')
  await expect.poll(() => pixels(page)).toBe(cropped)
  await button(page, 'Undo').click()
  await expect.poll(() => pixels(page)).toBe(whole)
  await expect(button(page, 'Undo')).toBeDisabled()
})

test('refuses an imported mask of another size than the photo', async ({ page }) => {
  await opened(page)
  await section(page, 'Cutout')
  await page.getByLabel('Mask file').setInputFiles(otherSize)
  await expect(page.getByText('The mask must have the same dimensions as the photo.')).toBeVisible()
})

test('drops a mask still being read once its photo has been left, even for the same photo opened again', async ({ page }) => {
  await opened(page)
  await section(page, 'Cutout')
  await page.evaluate(() => {
    // Keeps the file on its way to the worker that reads it, until it is let go.
    const post = Worker.prototype.postMessage
    Worker.prototype.postMessage = function (this: Worker, message: { kind?: string }, options?: StructuredSerializeOptions) {
      const send = () => post.call(this, message, options)
      if (message.kind !== 'import') return send()
      Object.assign(window, { release: send })
    } as typeof post
  })
  const model = page.getByRole('combobox', { name: 'Cutout model' })
  const chosen = await model.textContent()
  // The same size as the first sample, so that it is a mask that fits it.
  await page.getByLabel('Mask file').setInputFiles(portrait)
  await page.waitForFunction(() => 'release' in window)
  for (const [description, sample] of [['Man with glasses', 'Grey studio'], ['Woman with curly hair', 'Back light']]) {
    await button(page, 'Samples').click()
    await button(page, `Sample portrait: ${description}`).click()
    await expect(page.getByRole('group', { name: `Canvas, ${sample}` })).toBeVisible()
  }
  await page.evaluate(() => (window as unknown as { release(): void }).release())
  await page.waitForTimeout(1000)
  await expect(model).toHaveText(chosen!)
})

test('adds a model only after it has worked on the photo', async ({ page }) => {
  await opened(page)
  await section(page, 'Cutout')
  const select = page.getByRole('combobox', { name: 'Cutout model' })
  await select.click()
  await page.getByRole('option', { name: 'Add a model…' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('button', { name: 'Add model' })).toBeDisabled()
  await dialog.getByLabel('File').setInputFiles(model)
  await dialog.getByRole('button', { name: 'Test on this photo' }).click()
  await expect(dialog.getByText('The model works on this photo.')).toBeVisible()
  await dialog.getByRole('button', { name: 'Add model' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(select).toContainText('modnet-fp16-fa2fa546')
  await teal(page)
})

test('has no serious accessibility problem in the cutout and crop controls', async ({ page }) => {
  await opened(page)
  await section(page, 'Cutout')
  await button(page, 'Refine edges').click()
  const { violations } = await new AxeBuilder({ page }).analyze()
  expect(violations.filter(({ impact }) => impact === 'serious' || impact === 'critical')).toEqual([])
})

test('offers neither folder models nor fal.ai on a static site', async ({ page }) => {
  const asked: string[] = []
  page.on('request', (request) => new URL(request.url()).pathname.startsWith('/api/') && asked.push(request.url()))
  await opened(page)
  await section(page, 'Cutout')
  await page.getByRole('combobox', { name: 'Cutout model' }).click()
  await expect(page.getByRole('option')).toHaveText(['Portrait', 'Add a model…'])
  await expect(page.getByText('fal.ai')).toHaveCount(0)
  expect(asked).toEqual([])
})

/** The page as the local app serves it, with a fal.ai key and a model folder that cannot be read. */
async function served(page: Page, sent: string[]) {
  await page.addInitScript(() => sessionStorage.setItem('portraitator-token', 'secret'))
  await page.route('**/api/**', (route) => {
    const path = new URL(route.request().url()).pathname
    if (path === '/api/capabilities') return route.fulfill({ json: { models: true, fal: true } })
    if (path === '/api/models') return route.fulfill({ status: 500, json: { error: 'The model folder cannot be read.' } })
    sent.push(path)
    return route.fulfill({ status: 502, json: { error: 'fal.ai refused the photo.' } })
  })
}

test('asks before the first photo goes to fal.ai, and never sends one by itself', async ({ page }) => {
  const sent: string[] = []
  await served(page, sent)
  await page.goto('/')
  await expect(artwork(page)).toBeVisible()
  await section(page, 'Cutout')
  await expect(page.getByText('The model folder cannot be read.')).toBeVisible()
  const select = page.getByRole('combobox', { name: 'Cutout model' })
  const choose = async () => {
    await select.click()
    await page.getByRole('option', { name: 'BiRefNet (fal.ai)' }).click()
  }
  const question = page.getByRole('alertdialog')

  await choose()
  await expect(question).toContainText('Send this photo to fal.ai?')
  await question.getByRole('button', { name: 'Cancel' }).click()
  await expect(select).toContainText('Portrait')
  expect(sent).toEqual([])

  await choose()
  await question.getByRole('button', { name: 'Send photo' }).click()
  await expect(status(page)).toContainText('fal.ai refused the photo.')
  expect(sent).toEqual(['/api/fal/mask'])

  await openFile(page)
  await teal(page)
  await expect(select).toContainText('Portrait')
  expect(sent).toEqual(['/api/fal/mask'])

  // The sample opens again as the same image, and is neither sent nor agreed to by that.
  await page.getByRole('button', { name: 'Samples', exact: true }).click()
  await page.getByRole('button', { name: /^Sample portrait/ }).first().click()
  await expect(select).toContainText('Portrait')
  expect(sent).toEqual(['/api/fal/mask'])
  await choose()
  await expect(question).toContainText('Send this photo to fal.ai?')
})

/** The bytes of every file the page hands over, in order. */
function downloads(page: Page) {
  const files: Promise<Buffer>[] = []
  page.on('download', (download) => files.push(download.path().then((path) => readFile(path))))
  return files
}

const exporting = async (page: Page) => {
  await button(page, 'Export').click()
  await button(page, 'Download').click()
  await expect(button(page, 'Download')).toBeDisabled()
}

test('makes an export of the photo with its faces, however early it is asked for', async ({ page }) => {
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  await page.route(
    (url) => url.pathname.includes('blaze-face') && !url.searchParams.has('url'),
    async (route) => {
      await held
      await route.continue()
    },
  )
  await page.addInitScript(() => localStorage.setItem('portraitator-cutout', 'off'))
  const files = downloads(page)
  await page.goto('/')
  await openFile(page)

  // Given up while it waits, an export hands over nothing when the faces do arrive.
  await exporting(page)
  await button(page, 'Cancel').click()
  await expect(button(page, 'Download')).toBeEnabled()

  await button(page, 'Download').click()
  await expect(button(page, 'Download')).toBeDisabled()
  release()
  await expect(button(page, 'Download')).toBeEnabled()
  // By now the faces are known, so this one is what the first had to be.
  await button(page, 'Download').click()
  await expect.poll(() => files.length).toBe(2)
  const [early, late] = await Promise.all(files)
  expect(early!.equals(late!)).toBe(true)
})

test('makes an export of the photo cut out, however early it is asked for', async ({ page }) => {
  const release = await holdModel(page)
  const files = downloads(page)
  await page.goto('/')
  await page.getByLabel('Photo file').setInputFiles(portrait)
  await expect(page.getByRole('group', { name: 'Canvas, grey-studio.jpg' })).toBeVisible()
  // A choice of look is asking for a picture before the cutout is there.
  await page.getByRole('radio', { name: 'Classic ASCII', exact: true }).click()
  await exporting(page)
  release()
  await expect(button(page, 'Download')).toBeEnabled()
  await button(page, 'Download').click()
  await expect.poll(() => files.length).toBe(2)
  const [early, late] = await Promise.all(files)
  expect(early!.equals(late!)).toBe(true)
})

test('does not wait for a cutout that failed', async ({ page }) => {
  await page.route(modelUrl, (route) => route.abort())
  const files = downloads(page)
  await page.goto('/')
  await openFile(page)
  await expect(status(page)).toContainText('could not')
  await button(page, 'Export').click()
  await button(page, 'Download').click()
  await expect.poll(() => files.length).toBe(1)
  // Read before the test ends, which would call the download off.
  await Promise.all(files)
})

test('gives up an export that waits for its photo when another photo takes its place', async ({ page }) => {
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  await page.route(
    (url) => url.pathname.includes('blaze-face') && !url.searchParams.has('url'),
    async (route) => {
      await held
      await route.continue()
    },
  )
  await page.addInitScript(() => localStorage.setItem('portraitator-cutout', 'off'))
  const names: string[] = []
  page.on('download', (download) => names.push(download.suggestedFilename()))
  await page.goto('/')
  await openFile(page)
  await exporting(page)
  // A paste or a drop opens a photo from under the dialog.
  await page.getByLabel('Photo file').setInputFiles(otherSize)
  await expect(button(page, 'Download')).toBeEnabled()
  release()
  await button(page, 'Download').click()
  await expect.poll(() => names.length).toBeGreaterThan(0)
  expect(names).toEqual([expect.stringMatching(/^studio-suit-/)])
})

for (const [what, reset] of [
  ['the cutout', (page: Page) => button(page, 'Reset cutout settings').click()],
  [
    'everything',
    async (page: Page) => {
      await button(page, 'Main menu').click()
      await page.getByRole('menuitem', { name: 'Reset everything' }).click()
    },
  ],
] as const) {
  test(`keeps the chosen fal.ai cutout when resetting ${what} takes the brush strokes back`, async ({ page }) => {
    await served(page, [])
    // The photo itself serves as its mask.
    const mask = await readFile(portrait)
    await page.route('**/api/fal/mask', (route) => route.fulfill({ body: mask, contentType: 'image/jpeg' }))
    await opened(page)
    await section(page, 'Cutout')
    const select = page.getByRole('combobox', { name: 'Cutout model' })
    const shipped = await pixels(page)
    await select.click()
    await page.getByRole('option', { name: 'BiRefNet (fal.ai)' }).click()
    await page.getByRole('alertdialog').getByRole('button', { name: 'Send photo' }).click()
    await expect.poll(() => pixels(page)).not.toBe(shipped)
    await expect(artwork(page)).toHaveAttribute('aria-busy', 'false')
    const sent = await pixels(page)

    await button(page, 'Refine edges').click()
    const box = (await page.getByTestId('brush').boundingBox())!
    await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.6)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.6, { steps: 8 })
    await page.mouse.up()
    await expect.poll(() => pixels(page)).not.toBe(sent)
    await button(page, 'Done').click()
    await expect(artwork(page)).toHaveAttribute('aria-busy', 'false')
    const brushed = await pixels(page)

    await reset(page)
    await expect.poll(() => pixels(page)).toBe(sent)
    await expect(select).toContainText('BiRefNet')
    await button(page, 'Undo').click()
    await expect.poll(() => pixels(page)).toBe(brushed)
  })
}
