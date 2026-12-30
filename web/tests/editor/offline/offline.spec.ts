/** The built editor without a connection, and a newer build beside an open page. */
import { expect as baseExpect, test, type Page } from '@playwright/test'
import { fileURLToPath } from 'node:url'
import { build, preview, type PreviewServer } from 'vite'

// Software WebGL draws slowly, and the gallery draws beside the preview.
const expect = baseExpect.configure({ timeout: 60_000 })

const root = fileURLToPath(new URL('../../..', import.meta.url))
const outDir = fileURLToPath(new URL('../../../node_modules/.cache/offline-build', import.meta.url))
const portrait = fileURLToPath(new URL('../../../public/samples/studio-suit.jpg', import.meta.url))
const port = 5197
/** The local program answers to 127.0.0.1 alone, so the public editor stands in under this name. */
const address = `http://localhost:${port}/`
/** What the public site has to send for the runtime to use threads. */
const headers = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
  'Cross-Origin-Resource-Policy': 'same-origin',
}

/** A build under other file names is a newer version, whose server no longer has the older files. */
const make = (version = '') =>
  build({
    root,
    logLevel: 'error',
    build: {
      outDir,
      emptyOutDir: true,
      ...(version && { rolldownOptions: { output: { entryFileNames: `assets/${version}-[name]-[hash].js`, chunkFileNames: `assets/${version}-[name]-[hash].js` } } }),
    },
  })

let server: PreviewServer | undefined
const serve = async () => {
  server = await preview({ root, logLevel: 'error', build: { outDir }, preview: { host: 'localhost', port, strictPort: true, headers } })
}
const stop = async () => {
  const closing = server
  server = undefined
  if (!closing) return
  ;(closing.httpServer as import('node:http').Server).closeAllConnections()
  await closing.close()
}

test.beforeAll(async () => void (await make()))
test.beforeEach(serve)
test.afterEach(stop)

const artwork = (page: Page) => page.getByTestId('artwork')
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const detail = (page: Page) => page.getByRole('textbox', { name: 'Detail value' })

async function settled(page: Page) {
  await expect(artwork(page)).toBeVisible()
  await expect(artwork(page)).toHaveAttribute('aria-busy', 'false')
}

/** Whether the cutout model and runtime are on the device, which makes the editor complete there. */
const complete = (page: Page) =>
  page.evaluate(async () => {
    const held = await Promise.all((await caches.keys()).map(async (name) => (await (await caches.open(name)).keys()).map(({ url }) => url)))
    const urls = held.flat()
    return urls.some((url) => url.endsWith('.onnx') && url.includes('modnet')) && urls.some((url) => /ort-wasm[^/]*\.wasm$/.test(url))
  })

async function visit(page: Page) {
  await page.goto(address)
  await settled(page)
  await expect.poll(() => complete(page), { timeout: 120_000 }).toBe(true)
}

test('opens, cuts out, adds text, shows Flow and exports without a connection after one visit', async ({ page }) => {
  test.setTimeout(600_000)
  await visit(page)
  await stop()
  await page.reload()
  await settled(page)
  expect(await page.evaluate(() => [crossOriginIsolated, typeof SharedArrayBuffer])).toEqual([true, 'function'])

  await page.getByLabel('Photo file').setInputFiles(portrait)
  await expect(page.getByRole('status').filter({ hasText: 'Cutout ready' })).toBeAttached({ timeout: 180_000 })
  await settled(page)
  await button(page, 'Add text').click()
  await page.locator('textarea').fill('Offline')
  await settled(page)
  await button(page, 'Flow').click()
  await expect(page.getByRole('img', { name: 'Preview, Branch 1' })).toBeVisible()
  await button(page, 'Studio').click()
  await settled(page)
  await page.keyboard.press('Control+e')
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('dialog').getByRole('button', { name: 'Download' }).click()])
  expect(file.suggestedFilename()).toMatch(/\.png$/)
  expect(await file.failure()).toBeNull()

  // The encoders, which the visit never used, are there too.
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).first().click()
  await page.getByRole('tab', { name: 'Animation' }).click()
  await page.getByRole('radio', { name: 'Shimmering ASCII', exact: true }).click()
  await page.keyboard.press('Control+e')
  for (const format of ['MP4', 'GIF']) {
    await page.getByRole('dialog').getByRole('button', { name: format, exact: true }).click()
    const [moving] = await Promise.all([page.waitForEvent('download', { timeout: 180_000 }), page.getByRole('dialog').getByRole('button', { name: 'Download' }).click()])
    expect(moving.suggestedFilename()).toMatch(new RegExp(`\\.${format.toLowerCase()}$`))
    expect(await moving.failure()).toBeNull()
  }
})

test('leaves the API, launch links and the headless page to the server', async ({ page, context }) => {
  await visit(page)
  expect((await page.reload())!.fromServiceWorker()).toBe(true)
  expect((await page.goto(`${address}?code=abc`))!.fromServiceWorker()).toBe(false)
  // The renderer's page is not the editor, which a worker could have answered with for it.
  await page.goto(`${address}headless.html`)
  await expect(page).toHaveTitle('ASCII Portraitator renderer')
  await page.goto(address)
  await stop()
  const asked = await page.evaluate(() => fetch('/api/capabilities').then(() => 'answered', () => 'refused'))
  expect(asked).toBe('refused')
  // A tab of their own, whose error pages cut nothing else off.
  for (const path of ['?code=abc', 'headless.html']) {
    const tab = await context.newPage()
    await expect(tab.goto(address + path), path).rejects.toThrow()
    await tab.close()
  }
  const tab = await context.newPage()
  await tab.goto(address)
  await settled(tab)
})

test('registers no worker at the address of the local program', async ({ page }) => {
  await stop()
  server = await preview({ root, logLevel: 'error', build: { outDir }, preview: { host: '127.0.0.1', port, strictPort: true, headers } })
  await page.goto(`http://127.0.0.1:${port}/`)
  await settled(page)
  await page.waitForTimeout(1000)
  expect(await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length)).toBe(0)
})

test('can be installed, and colors its window as the theme is, from the first paint', async ({ page, context, browser }) => {
  await page.goto(address)
  await settled(page)
  const session = await context.newCDPSession(page)
  const { errors, data } = await session.send('Page.getAppManifest')
  expect(errors).toEqual([])
  const manifest = JSON.parse(data!) as { display: string; start_url: string; icons: { src: string; sizes: string }[] }
  expect([manifest.display, manifest.start_url]).toEqual(['standalone', './'])
  expect(manifest.icons.map(({ sizes }) => sizes)).toEqual(['192x192', '512x512', '512x512'])
  for (const { src, sizes } of manifest.icons) {
    const width = await page.evaluate(async (src) => (await createImageBitmap(await (await fetch(src)).blob())).width, src)
    expect(`${width}x${width}`, src).toBe(sizes)
  }

  const color = page.locator('meta[name="theme-color"]')
  await expect(color).toHaveAttribute('content', '#0a0a0b')
  await button(page, 'Switch to light theme').click()
  // As the style sheet has it, which a build shortens.
  await expect(color).toHaveAttribute('content', /^#fff(fff)?$/)
  // Set by the page itself, before the editor's script has run, which is kept from it here.
  const bare = await browser.newContext({ serviceWorkers: 'block' })
  await bare.addInitScript(() => localStorage.setItem('portraitator-theme', 'light'))
  await bare.route(/assets\/index-.*\.js/, (route) => route.abort())
  const early = await bare.newPage()
  await early.goto(address)
  await expect(early.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#ffffff')
  await bare.close()
})

test('keeps a waiting version whole through a plain reload of the only tab', async ({ page }) => {
  await make()
  await visit(page)
  await page.reload()
  await settled(page)
  await make('newer')
  await page.evaluate(async () => void (await (await navigator.serviceWorker.ready).update()))
  await expect(page.getByText('A new version is ready.')).toBeVisible()
  await page.reload()
  await settled(page)
  // The older worker goes on to fetch what it needs later, which is when it lets versions go.
  await page.waitForTimeout(6000)
  await button(page, 'Reload').click()
  const script = () => page.locator('script[type="module"][src]').getAttribute('src')
  await expect.poll(() => script().catch(() => null)).toContain('newer-')
  await settled(page)
  await stop()
  await page.reload()
  await settled(page)
  expect(await script()).toContain('newer-')
})

test('changes to a newer version only when asked, and keeps an older open page whole', async ({ page, context }) => {
  await make()
  await visit(page)
  await page.reload()
  await settled(page)
  const other = await context.newPage()
  await other.goto(address)
  await settled(other)
  const script = (of: Page) => of.locator('script[type="module"][src]').getAttribute('src')
  const older = await script(page)
  await detail(page).fill('90')
  await detail(page).press('Enter')
  await settled(page)

  await make('newer')
  await page.evaluate(async () => void (await (await navigator.serviceWorker.ready).update()))
  await expect(page.getByText('A new version is ready.')).toBeVisible()
  // A reload is no choice of the new version.
  await page.reload()
  await settled(page)
  expect(await script(page)).toBe(older)
  await expect(page.getByText('A new version is ready.')).toBeVisible()
  await button(page, 'Reload').click()
  await expect.poll(() => script(page).catch(() => older)).toContain('newer-')
  await settled(page)
  await expect(detail(page)).toHaveValue('90')

  // The other page is the older one still, and finds the files it has yet to ask for, also once the
  // newer one has fetched what it needs later, which is when older versions are let go.
  await page.waitForTimeout(6000)
  expect(await script(other)).toBe(older)
  await button(other, 'Flow').click()
  await expect(other.getByRole('img', { name: 'Preview, Branch 1' })).toBeVisible()
})
