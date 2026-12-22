import { fileURLToPath } from 'node:url'
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { createServer } from 'vite'
import type {} from './harness'

const harness = '/tests/masking/harness.html'

async function open(page: Page) {
  await page.goto(harness)
  await page.waitForFunction(() => window.masks !== undefined)
}

const hideWebgpu = (context: BrowserContext) =>
  context.addInitScript(() => Object.defineProperty(navigator, 'gpu', { value: undefined }))

/** Every request the pages and workers of the context make. */
function watch(context: BrowserContext) {
  const requests: { method: string; url: string; body: boolean }[] = []
  context.on('request', (request) => {
    const first = request.redirectedFrom()?.url() ?? request.url()
    requests.push({ method: request.method(), url: first, body: request.postDataBuffer() !== null })
  })
  return requests
}

/** Only plain downloads of the app and of the pinned model, so nothing that could carry a photo. */
function expectNoUploads(requests: ReturnType<typeof watch>, page: Page) {
  const app = new URL(page.url()).origin
  const model = 'https://huggingface.co/onnx-community/BiRefNet_lite-ONNX/resolve/de15b22ba131738a16dff04aab8bdf8dc32e3ac1/'
  for (const { method, url, body } of requests) {
    expect({ method, body }, url).toEqual({ method: 'GET', body: false })
    expect(url.startsWith(`${app}/`) || url.startsWith(model) || url.startsWith('https://cdn-lfs') || /^https:\/\/[^/]+\.hf\.co\//.test(url), url).toBe(true)
    expect(url.length, url).toBeLessThan(url.startsWith(app) ? 500 : 4000)
  }
}

for (const webgpu of [true, false]) {
  const name = webgpu ? 'as the browser comes' : 'with WebGPU turned off'

  test(`a user model works after a reload, ${name}`, async ({ page, context }) => {
    if (!webgpu) await hideWebgpu(context)
    const requests = watch(context)
    await open(page)
    await page.evaluate(() => window.masks.add('brightness'))
    await page.reload()
    await page.waitForFunction(() => window.masks !== undefined)
    const result = await page.evaluate(() => window.masks.maskWithStored())
    console.log(`user model on ${result.backend}`)
    expect(result.size).toEqual([64, 64])
    expect(result.middle).toBeGreaterThan(230)
    expect(result.corner).toBeLessThan(20)
    if (!webgpu) expect(result.backend).toBe('wasm')
    expectNoUploads(requests, page)
  })

  test(`the Quality cutout of a portrait, ${name}`, async ({ page, context }) => {
    test.setTimeout(900_000)
    if (!webgpu) await hideWebgpu(context)
    const requests = watch(context)
    await open(page)
    const result = await page.evaluate(async () => {
      const { masking, portrait, at } = window.masks
      let downloaded = 0
      const provider = masking.qualityProvider((received) => (downloaded = received))
      const available = await provider.available()
      const image = await portrait()
      const start = performance.now()
      try {
        const mask = await provider.mask(image, new AbortController().signal)
        return {
          available,
          downloaded,
          size: await provider.size(),
          seconds: (performance.now() - start) / 1000,
          backend: provider.backend,
          dimensions: [mask.width, mask.height],
          subject: [at(mask, 165, 130), at(mask, 100, 320), at(mask, 165, 70)],
          background: [at(mask, 30, 60), at(mask, 300, 20), at(mask, 250, 300)],
          coverage: mask.data.reduce((sum, value) => sum + value, 0) / mask.data.length / 255,
        }
      } catch (error) {
        return { available, downloaded, error: (error as Error).message }
      }
    })
    console.log(`Quality, ${name}: ${JSON.stringify(result)}`)
    expectNoUploads(requests, page)
    if (!webgpu) expect(result.available).toBe(false)
    // The macOS runner has a GPU, so this is where the model has to run.
    if (webgpu && process.platform === 'darwin') expect(result.available).toBe(true)
    if (!result.available) {
      // Without WebGPU the model cannot run, which is found out before anything is downloaded.
      expect(result).toEqual({ available: false, downloaded: 0, error: 'This device cannot run the model.' })
      return
    }
    expect(result.error).toBeUndefined()
    expect(result.backend).toBe('webgpu')
    expect(result.downloaded).toBe(result.size)
    expect(result.dimensions).toEqual([330, 412])
    for (const value of result.subject!) expect(value).toBeGreaterThan(200)
    for (const value of result.background!) expect(value).toBeLessThan(50)
    expect(result.coverage).toBeGreaterThan(0.3)
    expect(result.coverage).toBeLessThan(0.5)
  })
}

test('models with unsuitable shapes are rejected with the shapes, and nothing is stored', async ({ page }) => {
  await open(page)
  const result = await page.evaluate(async () => {
    const { add, cacheEntries } = window.masks
    const reason = (promise: Promise<unknown>) =>
      promise.then(
        () => 'accepted',
        (error: Error) => error.message,
      )
    return {
      identity: await reason(add('identity')),
      size: await reason(add('brightness', 16)),
      garbage: await reason(add('garbage')),
      entries: await cacheEntries(),
    }
  })
  expect(result.identity).toContain('input [1, 3, 8, 8] float32 and output [1, 3, 8, 8] float32')
  expect(result.size).toContain('input [1, 3, 8, 8] float32')
  expect(result.garbage).not.toBe('accepted')
  expect(result.entries).toBe(0)
})

test('screen color and imported masks stay on the device', async ({ page, context }) => {
  const requests = watch(context)
  await open(page)
  const result = await page.evaluate(async () => {
    const { masking, square, at } = window.masks
    const signal = new AbortController().signal
    const canvas = new OffscreenCanvas(64, 64)
    canvas.getContext('2d')!.putImageData(square(), 0, 0)
    const imported = await masking.importedProvider(await canvas.convertToBlob()).mask(square(), signal)
    const screen = await masking.screenProvider().mask(square(), signal)
    return [at(imported, 32, 32), at(imported, 2, 2), at(screen, 32, 32), at(screen, 2, 2)]
  })
  expect(result).toEqual([255, 0, 255, 0])
  expectNoUploads(requests, page)
})

const storedCases = [
  { name: 'a cancelled download', hang: true, error: 'aborted' },
  { name: 'a truncated download', hang: false, error: 'ended early' },
]

for (const { name, hang, error } of storedCases) {
  test(`${name} stores nothing`, async ({ page }) => {
    let requested = () => {}
    const started = new Promise<void>((resolve) => (requested = resolve))
    await page.route('**/model-download', async (route) => {
      requested()
      if (!hang) await route.fulfill({ body: 'part' })
    })
    await open(page)
    await page.evaluate(() => {
      const cancel = new AbortController()
      Object.assign(window, { cancel })
      const file = { url: `${location.origin}/model-download`, size: 100, sha256: '' }
      const result = window.masks.loadModelFile(file, cancel.signal).then(
        () => 'stored',
        (error: Error) => error.message,
      )
      Object.assign(window, { result })
    })
    await started
    if (hang) await page.evaluate(() => (window as unknown as { cancel: AbortController }).cancel.abort())
    const outcome = await page.evaluate(async () => ({
      message: await (window as unknown as { result: Promise<string> }).result,
      entries: await window.masks.cacheEntries(),
    }))
    expect(outcome.message).toContain(error)
    expect(outcome.entries).toBe(0)
  })
}

test('cancelling a model download leaves the current mask and rejects the job', async ({ page }) => {
  let requested = () => {}
  const started = new Promise<void>((resolve) => (requested = resolve))
  await page.route('**/api/capabilities', (route) => route.fulfill({ json: { models: true, fal: false } }))
  await page.route('**/api/models', (route) =>
    route.fulfill({ json: [{ id: 'slow', label: 'Slow', inputSize: 8, mean: [0, 0, 0], std: [1, 1, 1] }] }),
  )
  await page.route('**/api/models/slow/file', () => requested())
  await open(page)
  await page.evaluate(async () => {
    const { masking, square } = window.masks
    const current = await masking.screenProvider().mask(square(), new AbortController().signal)
    const before = String(current.data)
    const [slow] = (await masking.localApi()).providers
    const cancel = new AbortController()
    let mask = current
    const job = slow!.mask(square(), cancel.signal).then(
      (next) => {
        mask = next
        return 'replaced'
      },
      (error: Error) => error.name,
    )
    Object.assign(window, { cancel, job, unchanged: () => mask === current && String(mask.data) === before })
  })
  await started
  const outcome = await page.evaluate(async () => {
    const held = window as unknown as { cancel: AbortController; job: Promise<string>; unchanged: () => boolean }
    held.cancel.abort()
    return { job: await held.job, unchanged: held.unchanged(), entries: await window.masks.cacheEntries() }
  })
  expect(outcome).toEqual({ job: 'AbortError', unchanged: true, entries: 0 })
})

test('without a local server, no folder or fal.ai option exists', async ({ page }) => {
  await open(page)
  expect(await page.evaluate(() => window.masks.masking.localApi())).toEqual({ fal: false, providers: [] })
})

test('folder models and fal.ai go through the local API with its token', async ({ page }) => {
  const seen: { path: string; token: string | undefined }[] = []
  let upload = ''
  let mask = ''
  let model: number[] = []
  let refuse = false
  await page.route('**/api/**', async (route) => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    seen.push({ path, token: request.headers()['x-portraitator-token'] })
    if (path === '/api/capabilities') return route.fulfill({ json: { models: true, fal: true } })
    if (path === '/api/models') {
      return route.fulfill({ json: [{ id: 'mine', label: 'Mine', inputSize: 8, mean: [0, 0, 0], std: [1, 1, 1] }] })
    }
    if (path === '/api/models/mine/file') return route.fulfill({ body: Buffer.from(model) })
    if (refuse) return route.fulfill({ status: 401, json: { error: 'fal.ai refused the key.' } })
    upload = request.postDataBuffer()!.toString('latin1')
    return route.fulfill({ contentType: 'image/png', body: Buffer.from(mask, 'base64') })
  })
  await open(page)
  const made = await page.evaluate(async () => {
    document.head.insertAdjacentHTML('beforeend', '<meta name="portraitator-token" content="secret">')
    const { square, brightnessModel } = window.masks
    const canvas = new OffscreenCanvas(64, 64)
    canvas.getContext('2d')!.putImageData(square(), 0, 0)
    const png = new Uint8Array(await (await canvas.convertToBlob()).arrayBuffer())
    return { mask: btoa(String.fromCharCode(...png)), model: [...brightnessModel(8)] }
  })
  mask = made.mask
  model = made.model
  const result = await page.evaluate(async () => {
    const { masking, square, at } = window.masks
    const signal = new AbortController().signal
    const api = await masking.localApi()
    const masks = []
    for (const provider of [api.providers[0]!, api.providers[1]!]) {
      const made = await provider.mask(square(), signal)
      masks.push([at(made, 32, 32) > 230, at(made, 2, 2) < 20])
    }
    return { fal: api.fal, ids: api.providers.map((provider) => provider.id), masks }
  })
  expect(result).toEqual({
    fal: true,
    ids: [
      'folder:mine',
      'fal:fal-ai/birefnet/v2',
      'fal:fal-ai/bria/background/remove',
      'fal:fal-ai/imageutils/rembg',
    ],
    masks: [
      [true, true],
      [true, true],
    ],
  })
  for (const field of ['name="image"', 'name="endpoint"\r\n\r\nfal-ai/birefnet/v2', 'name="output"\r\n\r\nmask']) {
    expect(upload).toContain(field)
  }
  expect(seen.map((request) => request.token)).toEqual(seen.map(() => 'secret'))
  refuse = true
  const refused = page.evaluate(() =>
    window.masks.masking.falProvider('custom/model', 'cutout').mask(window.masks.square(), new AbortController().signal),
  )
  await expect(refused).rejects.toThrow('fal.ai refused the key.')
})

test('models run with threads on a cross-origin isolated page', async ({ page, context }) => {
  // A server of its own, as the headers have to reach the workers that workers start.
  const server = await createServer({
    root: fileURLToPath(new URL('../..', import.meta.url)),
    cacheDir: 'node_modules/.vite-isolated',
    server: {
      host: '127.0.0.1',
      port: 5198,
      headers: { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' },
    },
  })
  await server.listen()
  try {
    await hideWebgpu(context)
    await page.goto(`http://127.0.0.1:5198${harness}`)
    await page.waitForFunction(() => window.masks !== undefined)
    expect(await page.evaluate(() => crossOriginIsolated)).toBe(true)
    await page.evaluate(() => window.masks.add('brightness'))
    expect((await page.evaluate(() => window.masks.maskWithStored())).middle).toBeGreaterThan(230)
  } finally {
    await server.close()
  }
})
