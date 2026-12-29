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
