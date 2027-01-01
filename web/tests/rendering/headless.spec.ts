import { expect, test } from '@playwright/test'
import { open } from './support'

test.beforeEach(({ page }) => open(page))

test('the page of the command line draws the pixels of the editor’s export, turned and before a picture', async ({ page }) => {
  const posted: Buffer[] = []
  await page.route('**/job-result/**', (route) => {
    posted.push(route.request().postDataBuffer()!)
    return route.fulfill({ status: 200 })
  })
  const result = await page.evaluate(async () => {
    const { effects, engine, output, portrait, detectFaces } = window.studio
    const { subjectCrop, importedProvider, decodeImage, decodePicture } = await window.studio.headless()
    const file = async (width: number, height: number, draw: (context: OffscreenCanvasRenderingContext2D) => void) => {
      const canvas = new OffscreenCanvas(width, height)
      draw(canvas.getContext('2d')!)
      return canvas.convertToBlob()
    }
    const { image, mask } = portrait()
    const photo = await file(image.width, image.height, (context) => context.putImageData(new ImageData(new Uint8ClampedArray(image.data), image.width, image.height), 0, 0))
    const cut = await file(image.width, image.height, (context) => {
      const gray = context.createImageData(image.width, image.height)
      mask.data.forEach((value, i) => gray.data.set([value, value, value, 255], i * 4))
      context.putImageData(gray, 0, 0)
    })
    // Larger than a picture is kept at, so that both have to make it smaller the same way.
    const picture = await file(5000, 3000, (context) => {
      for (let i = 0; i < 100; i++) {
        context.fillStyle = `hsl(${i * 37} 60% ${20 + (i % 60)}%)`
        context.fillRect((i * 613) % 5000, (i * 977) % 3000, 900, 500)
      }
    })
    const turn = { rotate: 90 as const, flipX: true, straighten: 7 }
    const look = { version: 1, style: { id: 'ascii' }, backdrop: 'picture' }

    const report = await window.portraitator.run({
      photo: URL.createObjectURL(photo),
      mask: URL.createObjectURL(cut),
      picture: URL.createObjectURL(picture),
      turn,
      recipe: look,
      aspect: '4:5',
      size: 2000,
      format: 'png',
      result: `${location.origin}/job-result`,
    })

    // The editor's side: its own decoding, mask import, face search and export.
    const signal = new AbortController().signal
    const decoded = await decodeImage(photo)
    const subject = await importedProvider(cut).mask(decoded, signal)
    // The crop is in the turned picture.
    const upright = engine.turnedPhoto({ image: decoded, mask: subject, turn })
    const alpha = new Uint8ClampedArray(upright.image.data)
    upright.mask!.data.forEach((value, i) => (alpha[i * 4 + 3] = (alpha[i * 4 + 3]! * value) / 255))
    const { blob } = await output.renderPng(
      engine.createRenderer(effects.registry),
      {
        image: decoded,
        mask: subject,
        faces: await detectFaces(decoded, signal, turn),
        turn,
        crop: subjectCrop(new ImageData(alpha, upright.image.width, upright.image.height), '4:5'),
        picture: await decodePicture(picture),
      },
      effects.parseRecipe(look),
      { size: '2k' },
    )
    const bytes = new Uint8Array(await blob.arrayBuffer())
    let binary = ''
    for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
    return { report, editor: btoa(binary) }
  })
  expect(result.report.refused).toBeUndefined()
  expect(result.report.notice).toBeUndefined()
  const compared = await page.evaluate(
    async ([cli, editor]) => {
      const [a, b] = [await window.studio.load(cli), await window.studio.load(editor)]
      let different = a.data.length === b.data.length ? 0 : -1
      for (let i = 0; different >= 0 && i < a.data.length; i++) if (a.data[i] !== b.data[i]) different++
      return { size: [a.width, a.height, b.width, b.height], different }
    },
    [posted[0]!.toString('base64'), result.editor] as const,
  )
  expect(compared).toEqual({ size: [1600, 2000, 1600, 2000], different: 0 })
})

test('the page of the command line refuses a picture with nothing cut out, and says when one is missing', async ({ page }) => {
  await page.route('**/job-result/**', (route) => route.fulfill({ status: 200 }))
  const result = await page.evaluate(async () => {
    await window.studio.headless()
    const canvas = new OffscreenCanvas(200, 250)
    canvas.getContext('2d')!.fillRect(50, 50, 100, 150)
    const opaque = new OffscreenCanvas(200, 250)
    const context = opaque.getContext('2d')!
    context.fillRect(0, 0, 200, 250)
    const job = async (photo: OffscreenCanvas) => ({
      photo: URL.createObjectURL(await photo.convertToBlob()),
      size: 200,
      format: 'png' as const,
      result: `${location.origin}/job-result`,
    })
    const picture = URL.createObjectURL(await opaque.convertToBlob())
    const refused = await window.portraitator.run({ ...(await job(opaque)), matte: 'keep', picture })
    const missing = await window.portraitator.run({ ...(await job(canvas)), recipe: { version: 1, style: { id: 'ascii' }, backdrop: 'picture' } })
    return { refused: refused.refused, notice: missing.notice }
  })
  expect(result.refused).toBe('A background picture needs a subject that is cut out from the photo.')
  expect(result.notice).toBe('The look uses a background picture of its own, and none was given.')
})

test('the page of the command line refuses a picture it cannot read before it has anything cut out', async ({ page }) => {
  let cut = 0
  await page.route('**/job-mask', (route) => {
    cut++
    return route.fulfill({ status: 500 })
  })
  const refused = await page.evaluate(async () => {
    await window.studio.headless()
    const canvas = new OffscreenCanvas(100, 100)
    canvas.getContext('2d')!.fillRect(0, 0, 100, 100)
    const report = await window.portraitator.run({
      photo: URL.createObjectURL(await canvas.convertToBlob()),
      // Stands for every way of cutting out, of which one is paid for.
      mask: `${location.origin}/job-mask`,
      picture: URL.createObjectURL(new Blob(['not a picture'], { type: 'image/png' })),
      size: 200,
      format: 'png',
      result: `${location.origin}/job-result`,
    })
    return report.refused
  })
  expect(refused).toContain('The background picture cannot be used')
  expect(cut).toBe(0)
})

test('the page of the command line says of a grid too that its picture is missing', async ({ page }) => {
  await page.route('**/job-result/**', (route) => route.fulfill({ status: 200 }))
  const notice = await page.evaluate(async () => {
    await window.studio.headless()
    const canvas = new OffscreenCanvas(200, 250)
    canvas.getContext('2d')!.fillRect(50, 50, 100, 150)
    const report = await window.portraitator.run({
      photo: URL.createObjectURL(await canvas.convertToBlob()),
      recipe: { version: 1, style: { id: 'ascii' }, backdrop: 'picture' },
      grid: [],
      size: 2000,
      format: 'png',
      result: `${location.origin}/job-result`,
    })
    return report.notice
  })
  expect(notice).toBe('The look uses a background picture of its own, and none was given.')
})

test('a graph draws the same in the command line, in the editor’s export at every size, and in a moving export', async ({ page }) => {
  const posted: Buffer[] = []
  await page.route('**/job-result/**', (route) => {
    posted.push(route.request().postDataBuffer()!)
    return route.fulfill({ status: 200 })
  })
  const results = await page.evaluate(async () => {
    const { effects, engine, output, portrait, compare, detectFaces } = window.studio
    const { subjectCrop, decodeImage, importedProvider } = await window.studio.headless()
    const graph = {
      version: 3,
      seconds: 2,
      nodes: [
        { id: 'photo', type: 'photo' },
        { id: 'ascii', type: 'style', input: 'photo', style: { id: 'ascii', params: { columns: 80 } } },
        { id: 'grain', type: 'effect', input: 'ascii', effect: 'grain', params: { rate: 12 } },
        { id: 'mosaic', type: 'style', input: 'grain', style: { id: 'mosaic' } },
        { id: 'both', type: 'merge', inputs: [{ from: 'photo' }, { from: 'mosaic', blend: 'screen', opacity: 0.8 }] },
        { id: 'last', type: 'effect', input: 'both', effect: 'bloom' },
      ],
      output: 'last',
    }
    const file = async ({ width, height, data }: { width: number; height: number; data: Uint8ClampedArray | Uint8Array }) => {
      const canvas = new OffscreenCanvas(width, height)
      canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(data), width, height), 0, 0)
      return canvas.convertToBlob()
    }
    const { image, mask } = portrait()
    const gray = new Uint8ClampedArray(mask!.data.length * 4).fill(255)
    mask!.data.forEach((value, i) => gray.set([value, value, value], i * 4))
    const [photo, cut] = [await file(image), await file({ ...image, data: gray })]
    const signal = new AbortController().signal
    const decoded = await decodeImage(photo)
    const subject = await importedProvider(cut).mask(decoded, signal)
    // Framed around the person, as the command line frames a photo that is cut out.
    const alpha = new Uint8ClampedArray(decoded.data)
    subject.data.forEach((value, i) => (alpha[i * 4 + 3] = (alpha[i * 4 + 3]! * value) / 255))
    const crop = subjectCrop(new ImageData(alpha, decoded.width, decoded.height), 'original')
    const given = { image: decoded, mask: subject, faces: await detectFaces(decoded, signal), crop }
    const parsed = effects.parseGraph(graph)
    const exporter = engine.createRenderer(effects.registry)
    const sides = { owner: 'export', nodes: parsed.nodes.map(({ id }) => id) }
    const sizes: number[] = []
    const moving: number[] = []
    const base64 = async (blob: Blob) => {
      const bytes = new Uint8Array(await blob.arrayBuffer())
      let binary = ''
      for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
      return btoa(binary)
    }
    const editor: string[] = []
    for (const size of ['2k', '4k', 'original'] as const) {
      const { blob } = await output.renderPng(engine.createRenderer(effects.registry), given, parsed, { size })
      const longest = output.longestEdge(size, given)
      const report = await window.portraitator.run({
        photo: URL.createObjectURL(photo),
        mask: URL.createObjectURL(cut),
        recipe: graph,
        size: longest,
        aspect: 'original',
        format: 'png',
        result: `${location.origin}/job-result`,
      })
      if (report.refused) throw new Error(report.refused)
      editor.push(await base64(blob))
      sizes.push(longest)
    }
    for (const phase of [0, 0.25, 0.75]) {
      const bitmap = await exporter.renderBitmap(given, parsed, { size: 400, phase, sides })
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
      const context = canvas.getContext('2d')!
      context.drawImage(bitmap, 0, 0)
      const frame = context.getImageData(0, 0, canvas.width, canvas.height)
      const still = await engine.createRenderer(effects.registry).render(given, parsed, { size: 400, phase })
      // A 2D canvas, which the frame is read through, rounds the color of a pixel that is partly clear.
      moving.push(compare(still.image, frame).max)
    }
    return { editor, sizes, moving }
  })
  for (const most of results.moving) expect(most).toBeLessThanOrEqual(1)
  for (const [i, editor] of results.editor.entries()) {
    const compared = await page.evaluate(
      async ([cli, made]) => {
        const [a, b] = [await window.studio.load(cli), await window.studio.load(made)]
        let different = a.data.length === b.data.length ? 0 : -1
        for (let i = 0; different >= 0 && i < a.data.length; i++) if (a.data[i] !== b.data[i]) different++
        return { longest: Math.max(a.width, a.height), different }
      },
      [posted[i]!.toString('base64'), editor] as const,
    )
    expect(compared).toEqual({ longest: results.sizes[i], different: 0 })
  }
})
