import AxeBuilder from '@axe-core/playwright'
import { expect as baseExpect, test, type Page } from '@playwright/test'
import { fileURLToPath } from 'node:url'

// Software WebGL draws slowly, and the gallery draws beside the preview.
const expect = baseExpect.configure({ timeout: 60_000 })

const portrait = fileURLToPath(new URL('../../public/samples/grey-studio.jpg', import.meta.url))

const artwork = (page: Page) => page.getByTestId('artwork')
const pixels = (page: Page) => artwork(page).evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL())
const card = (page: Page, name: string) => page.getByRole('radio', { name, exact: true })
const sample = (page: Page) => page.getByRole('button', { name: 'Sample portrait: Woman in an orange suit' })
const undo = (page: Page) => page.getByRole('button', { name: 'Undo', exact: true })
const redo = (page: Page) => page.getByRole('button', { name: 'Redo', exact: true })
const columns = (page: Page) => page.getByRole('textbox', { name: 'Columns value' })

async function openSample(page: Page) {
  await page.goto('/')
  // The gallery draws once the sample and its face are loaded, which opening it then reuses.
  await expect(page.locator('[data-thumbnail="look:a-classic"]')).toBeVisible()
  await sample(page).click()
  await expect(artwork(page)).toBeVisible()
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

test('shows the first screen with a gallery of the first sample and disabled settings', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByText('Drop a photo here')).toBeVisible()
  await expect(page.getByText('or paste from the clipboard')).toBeVisible()
  await expect(page.getByText('Your photo stays on this device.')).toBeVisible()
  await expect(page.getByRole('button', { name: /^Sample portrait:/ })).toHaveCount(3)
  await expect(page.locator('[data-thumbnail="look:a-classic"]')).toBeVisible()
  await expect(columns(page)).toBeDisabled()
  await expect(undo(page)).toBeDisabled()
})

test('opens a photo and shows a chosen style without a render button', async ({ page }) => {
  await page.goto('/')
  await page.locator('input[type=file]').setInputFiles(portrait)
  await expect(artwork(page)).toBeVisible()
  await expect(page.getByTitle('grey-studio.jpg')).toBeVisible()
  const first = await pixels(page)
  await page.getByRole('tab', { name: 'Styles' }).click()
  for (const group of ['Characters', 'Pixels and lights', 'Print']) {
    await expect(page.getByRole('heading', { name: group })).toBeVisible()
  }
  await card(page, 'Braille dots').click()
  await redrawn(page, first)
  await expect(page.getByRole('button', { name: /render/i })).toHaveCount(0)
  const longest = await artwork(page).evaluate((canvas: HTMLCanvasElement) => Math.max(canvas.width, canvas.height))
  expect(longest).toBeLessThanOrEqual(1400)
})

test('opens a pasted and a dropped photo', async ({ page }) => {
  await page.goto('/')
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
  await expect(page.getByTitle('pasted.jpg')).toBeVisible()
  await give('drop', 'dropped.jpg')
  await expect(page.getByTitle('dropped.jpg')).toBeVisible()
})

test('makes a slider drag a single undo step', async ({ page }) => {
  await openSample(page)
  await expect(page.locator('input[type=range][aria-label="Columns"]')).toHaveCount(1)
  const start = await columns(page).inputValue()
  const before = await pixels(page)
  await expect(undo(page)).toBeDisabled()

  const thumb = page.locator('[data-slot=slider-thumb]').first()
  const box = (await thumb.boundingBox())!
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
  await page.mouse.move(x, y)
  await page.mouse.down()
  for (let step = 1; step <= 5; step++) await page.mouse.move(x + step * 12, y)
  await page.mouse.up()
  const dragged = await columns(page).inputValue()
  expect(Number(dragged)).toBeGreaterThan(Number(start))
  await redrawn(page, before)

  await undo(page).click()
  await expect(columns(page)).toHaveValue(start)
  await expect(undo(page)).toBeDisabled()
  await redo(page).click()
  await expect(columns(page)).toHaveValue(dragged)

  await page.keyboard.press('Control+z')
  await expect(columns(page)).toHaveValue(start)
  await page.keyboard.press('Control+Shift+Z')
  await expect(columns(page)).toHaveValue(dragged)
})

test('takes a typed value, refuses one out of range and resets to the default', async ({ page }) => {
  await openSample(page)
  await columns(page).fill('200')
  await columns(page).press('Enter')
  await expect(page.locator('input[type=range][aria-label="Columns"]')).toHaveValue('200')
  await columns(page).fill('9000')
  await columns(page).press('Enter')
  await expect(page.getByText('Enter a whole number from 24 to 320.')).toBeVisible()
  await expect(page.locator('input[type=range][aria-label="Columns"]')).toHaveValue('200')
  await page.getByRole('button', { name: 'Reset Columns' }).click()
  await expect(columns(page)).toHaveValue('168')
  await expect(page.getByRole('button', { name: 'Reset Columns' })).toHaveCount(0)
})

test('shows the photo while Compare is held', async ({ page }) => {
  await openSample(page)
  const original = page.getByTestId('original')
  await expect(original).toBeHidden()
  await page.getByRole('button', { name: 'Compare' }).hover()
  await page.mouse.down()
  await expect(original).toBeVisible()
  // What is transparent in the photo shows the checkerboard, not the artwork.
  await expect(artwork(page)).toBeHidden()
  await page.mouse.up()
  await expect(artwork(page)).toBeVisible()
  await expect(original).toBeHidden()
  await page.getByRole('button', { name: 'Compare' }).focus()
  await page.keyboard.down('Space')
  await expect(original).toBeVisible()
  await page.keyboard.up('Space')
  await expect(original).toBeHidden()
})

test('shuffles the chosen look as one undo step', async ({ page }) => {
  await openSample(page)
  const before = await pixels(page)
  await page.getByRole('button', { name: 'Shuffle' }).click()
  await redrawn(page, before)
  await expect(card(page, 'Classic ASCII')).toBeChecked()
  await undo(page).click()
  await expect.poll(() => pixels(page)).toBe(before)
  await expect(undo(page)).toBeDisabled()
})

test('saves, applies, keeps and deletes a preset', async ({ page }) => {
  await openSample(page)
  await page.getByRole('tab', { name: 'My presets' }).click()
  await expect(page.getByText('Save the current look to find it here.')).toBeVisible()
  await page.getByRole('button', { name: 'Save current look' }).click()
  await page.getByRole('textbox', { name: 'Name' }).fill('Evening')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByText('Preset saved')).toBeVisible()
  await expect(card(page, 'Evening')).toBeChecked()

  await page.reload()
  await page.getByRole('tab', { name: 'My presets' }).click()
  await card(page, 'Evening').click()
  await expect(artwork(page)).toBeVisible()
  await page.getByRole('button', { name: 'Delete preset Evening' }).click()
  await expect(card(page, 'Evening')).toHaveCount(0)
  await page.locator('[data-sonner-toast]').getByRole('button', { name: 'Undo' }).click()
  await expect(card(page, 'Evening')).toBeVisible()
})

test('says when a file cannot be opened', async ({ page }) => {
  await page.goto('/')
  await page.locator('input[type=file]').setInputFiles({ name: 'notes.png', mimeType: 'image/png', buffer: Buffer.from('not a picture') })
  await expect(page.getByRole('alert').filter({ hasText: 'This file could not be opened. Choose a PNG, JPEG or WebP.' })).toBeVisible()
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
  await page.locator('input[type=file]').setInputFiles({ name: 'ramp.png', mimeType: 'image/png', buffer: Buffer.from(url.split(',')[1]!, 'base64') })
  await page.getByRole('button', { name: /^Photo adjustments/ }).click()
  await expect(page.getByText('No face found')).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Face detail value' })).toBeDisabled()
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

test('draws again after a lost context, and offers a reload after a second loss', async ({ page }) => {
  await page.addInitScript(() => {
    const contexts: WebGL2RenderingContext[] = []
    Object.assign(window, { contexts })
    const original = OffscreenCanvas.prototype.getContext
    OffscreenCanvas.prototype.getContext = function (this: OffscreenCanvas, type: string, ...rest: unknown[]) {
      const context = original.call(this, type as '2d', ...(rest as []))
      if (type === 'webgl2' && context) contexts.push(context as unknown as WebGL2RenderingContext)
      return context
    } as typeof original
  })
  const lose = () =>
    page.evaluate(() => {
      const { contexts } = window as unknown as { contexts: WebGL2RenderingContext[] }
      for (const gl of contexts) if (!gl.isContextLost()) gl.getExtension('WEBGL_lose_context')!.loseContext()
    })
  const draws = async (value: string) => {
    const before = await pixels(page)
    await columns(page).fill(value)
    await columns(page).press('Enter')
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
  expect(await surface()).toBe('rgb(24, 24, 27)')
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
  await expect(page.getByText('Drop a photo here')).toBeVisible()
  expect(await themes()).toEqual([false])
})

const layouts = [
  { width: 1440, height: 900 },
  { width: 900, height: 800 },
  { width: 390, height: 844 },
]

for (const size of layouts) {
  test(`lays the regions out at ${size.width}px without scrolling sideways`, async ({ page }) => {
    await page.setViewportSize(size)
    await openSample(page)
    const box = async (role: 'navigation' | 'main' | 'complementary') => (await page.getByRole(role).boundingBox())!
    const [gallery, canvas, inspector] = [await box('navigation'), await box('main'), await box('complementary')]
    if (size.width >= 1100) {
      expect(gallery.x + gallery.width).toBeLessThanOrEqual(canvas.x)
      expect(canvas.x + canvas.width).toBeLessThanOrEqual(inspector.x)
      expect(gallery.width).toBe(240)
      expect(inspector.width).toBe(304)
    } else if (size.width >= 700) {
      expect(canvas.y + canvas.height).toBeLessThanOrEqual(gallery.y)
      expect(canvas.x + canvas.width).toBeLessThanOrEqual(inspector.x)
      expect(gallery.width).toBe(canvas.width)
    } else {
      expect(canvas.height).toBeGreaterThanOrEqual(size.height * 0.45 - 1)
      expect(canvas.y + canvas.height).toBeLessThanOrEqual(gallery.y)
      expect(gallery.y + gallery.height).toBeLessThanOrEqual(inspector.y)
      await expect(page.getByRole('complementary').getByRole('tab')).toHaveText(['Style', 'Color', 'Effects', 'Adjust'])
    }
    const overflow = await page.evaluate(
      () => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - window.innerWidth,
    )
    expect(overflow).toBeLessThanOrEqual(0)
    for (const name of ['Open photo', 'Undo', /theme$/]) {
      const button = (await page.getByRole('banner').getByRole('button', { name }).boundingBox())!
      expect(button.x + button.width).toBeLessThanOrEqual(size.width)
    }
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
  await expect(page.locator('[data-thumbnail="look:a-classic"]')).toBeVisible()
  await check('first screen')

  await sample(page).click()
  await expect(artwork(page)).toBeVisible()
  for (const section of ['Color', 'Effects', 'Photo adjustments']) {
    await page.getByRole('button', { name: new RegExp(`^${section}`) }).click()
  }
  await page.getByRole('switch', { name: 'Grain' }).click()
  await check('editor')

  await page.getByRole('tab', { name: 'Styles' }).click()
  await check('styles')

  await page.getByRole('tab', { name: 'My presets' }).click()
  await page.getByRole('button', { name: 'Save current look' }).click()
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
  expect(await background('[data-slot=select-content]')).toBe('rgb(24, 24, 27)')
  await page.getByRole('option', { name: 'Detailed' }).click()
  await page.getByRole('tab', { name: 'My presets' }).click()
  await page.getByRole('button', { name: 'Save current look' }).click()
  expect(await background('[data-slot=dialog-content]')).toBe('rgb(24, 24, 27)')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.locator('[data-sonner-toast]')).toBeVisible()
  expect(await background('[data-sonner-toast]')).toBe('rgb(24, 24, 27)')
  expect(errors).toEqual([])
})

const corrupt = { name: 'notes.png', mimeType: 'image/png', buffer: Buffer.from('not a picture') }
const open = (page: Page, file: string | typeof corrupt) => page.locator('input[type=file]').setInputFiles(file)

for (const size of [
  { width: 568, height: 320 },
  { width: 844, height: 390 },
]) {
  test(`keeps the settings usable at ${size.width} by ${size.height}`, async ({ page }) => {
    await page.setViewportSize(size)
    await openSample(page)
    expect((await page.getByRole('complementary').boundingBox())!.height).toBeGreaterThanOrEqual(200)
    await columns(page).scrollIntoViewIfNeeded()
    await expect(columns(page)).toBeInViewport({ ratio: 1 })
    const gallery = (await page.getByRole('navigation').boundingBox())!
    const content = await page.getByRole('navigation').evaluate((element) => element.scrollHeight)
    expect(content).toBeLessThanOrEqual(Math.ceil(gallery.height))
    if (size.width < 700) {
      expect(gallery.y + gallery.height).toBeLessThanOrEqual((await page.getByRole('complementary').boundingBox())!.y + 1)
    }
  })
}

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
  await page.getByRole('button', { name: /^Photo adjustments/ }).click()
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
  await page.addInitScript(() => {
    const original = WebGL2RenderingContext.prototype.getError
    let failed = false
    WebGL2RenderingContext.prototype.getError = function (this: WebGL2RenderingContext) {
      if (failed) return original.call(this)
      failed = true
      return this.INVALID_OPERATION
    }
  })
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
  await page.getByRole('tab', { name: 'My presets' }).click()
  await page.getByRole('button', { name: 'Save current look' }).click()
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('could not keep the preset')
  await expect(page.getByText('Preset saved')).toHaveCount(0)
})

test('refuses a color that is none', async ({ page }) => {
  await openSample(page)
  await page.getByRole('button', { name: /^Color/ }).click()
  await page.getByRole('button', { name: /^Background:/ }).click()
  const hex = page.getByRole('textbox', { name: 'Background hex value' })
  await hex.fill('purple-ish')
  await hex.press('Enter')
  await expect(page.getByText('Enter a color such as #2C0842')).toBeVisible()
})

test('tries a failed rendering again', async ({ page }) => {
  await page.addInitScript(() => {
    const original = WebGL2RenderingContext.prototype.getError
    WebGL2RenderingContext.prototype.getError = function (this: WebGL2RenderingContext) {
      return (window as { broken?: boolean }).broken ? this.INVALID_OPERATION : original.call(this)
    }
  })
  const broken = (value: boolean) => page.evaluate((value) => Object.assign(window, { broken: value }), value)
  await openSample(page)
  const before = await pixels(page)
  await broken(true)
  await columns(page).fill('60')
  await columns(page).press('Enter')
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

test('zooms in, pans with the mouse and fits again', async ({ page }) => {
  await openSample(page)
  const width = async () => (await artwork(page).boundingBox())!.width
  const fitted = await width()
  const zoomIn = page.getByRole('button', { name: 'Zoom in' })
  await zoomIn.click()
  await zoomIn.click()
  await expect.poll(width).toBeCloseTo(fitted * 2, 0)

  const canvas = page.getByRole('group', { name: /^Canvas/ })
  const scrolled = () => canvas.evaluate((element) => element.scrollLeft)
  const start = await scrolled()
  const box = (await canvas.boundingBox())!
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x - 60, y)
  await page.mouse.up()
  expect(await scrolled()).toBeCloseTo(start + 60, 0)

  await page.getByRole('button', { name: 'Zoom: 200%, fit' }).click()
  await expect.poll(width).toBeCloseTo(fitted, 0)
})
