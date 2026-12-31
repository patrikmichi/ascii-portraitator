/** Merged pictures in every kind of file, and as the command line draws them. */
import { expect, test } from '@playwright/test'
import { open, save } from './support'

test.beforeEach(({ page }) => open(page))

const picture = {
  version: 2,
  adjust: { auto: false },
  faceDetail: 0,
  nodes: [
    { id: 'a', type: 'look', style: { id: 'ascii', params: { columns: 64 } }, post: [{ id: 'grain' }] },
    { id: 'b', type: 'look', style: { id: 'full-block', params: { columns: 40 } }, color: { ink: '#FF3030', background: '#FFFFFF' } },
    {
      id: 'ab',
      type: 'merge',
      inputs: ['a', 'b'],
      blend: 'screen',
      opacity: 0.8,
      mask: { source: 'gradient', angle: 180 },
      post: [{ id: 'vignette' }],
    },
  ],
}

test('the page of the command line draws a merged recipe as the editor’s export does', async ({ page }) => {
  const posted: Buffer[] = []
  await page.route('**/job-result/**', (route) => {
    posted.push(route.request().postDataBuffer()!)
    return route.fulfill({ status: 200 })
  })
  const result = await page.evaluate(async (recipe) => {
    const { effects, engine, portrait } = window.studio
    await window.studio.headless()
    const { image } = portrait()
    const canvas = new OffscreenCanvas(image.width, image.height)
    canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(image.data), image.width, image.height), 0, 0)
    const photo = URL.createObjectURL(await canvas.convertToBlob())
    const run = (more: object) =>
      window.portraitator.run({ photo, recipe, matte: 'keep', aspect: 'original', size: 1000, format: 'png', result: `${location.origin}/job-result`, ...more } as never)
    const report = await run({})
    const own = (await engine.createRenderer(effects.registry).render({ image }, effects.parsePicture(recipe), { size: 1000 })).image
    const grid = await run({ grid: [] })
    const styled = await run({ style: 'ascii' })
    const text = await run({ format: 'text' })
    const svg = await run({ format: 'svg' })
    return { report, own: await window.studio.png(own), grid: grid.refused, styled: styled.refused, text, svg }
  }, picture)

  expect(result.report.outputs).toMatchObject([{ name: 'merged', format: 'png', style: 'merged' }])
  const difference = await page.evaluate(
    async ([a, b]) => window.studio.compare(await window.studio.load(a!), await window.studio.load(b!)),
    [posted[0]!.toString('base64'), result.own],
  )
  expect(difference.differing).toBe(0)
  expect(result.grid).toContain('not a merged picture')
  expect(result.styled).toContain('change its sides in the recipe')
  expect(result.text.notice).toContain('one layer of one side')
  expect(result.svg.notice).toContain('Post effects are not part of SVG.')
})

test('a merged SVG looks like the picture, and names a side that it leaves out', async ({ page }) => {
  const result = await page.evaluate(async (recipe) => {
    const { effects, engine, output, portrait, compare } = window.studio
    const renderer = engine.createRenderer(effects.registry)
    const photo = portrait()
    const plain = { ...recipe, nodes: recipe.nodes.map((node) => ({ ...node, post: [] })) }
    const merged = effects.parsePicture(plain)
    const { image } = await renderer.render(photo, merged, { size: 700 })
    const made = await output.toSvg(renderer, photo, merged, { size: 700 })
    const drawn = new Image()
    drawn.src = URL.createObjectURL(new Blob([made.svg], { type: 'image/svg+xml' }))
    await drawn.decode()
    const canvas = new OffscreenCanvas(image.width, image.height)
    const context = canvas.getContext('2d')!
    context.drawImage(drawn, 0, 0)
    const svg = context.getImageData(0, 0, image.width, image.height)
    const cells = (bitmap: ImageData | { width: number; height: number; data: Uint8ClampedArray }) => engine.resample(bitmap, 16, 20)
    const textless = effects.parsePicture({
      ...plain,
      nodes: [plain.nodes[0], { id: 'b', type: 'look', style: { id: 'dither' } }, plain.nodes[2]],
    })
    const partial = await output.toSvg(renderer, photo, textless, { size: 700 })
    return {
      mean: compare(cells(image), cells(svg)).mean,
      notice: made.notice,
      left: partial.notice,
      png: await window.studio.png(image),
      svg: await window.studio.png(svg),
    }
  }, picture)
  save('merge/picture.png', result.png)
  save('merge/from-svg.png', result.svg)
  expect(result.mean).toBeLessThan(14)
  expect(result.notice).toBeUndefined()
  expect(result.left).toContain('Side 2 (dither) has no SVG form and is left out.')
})

test('the frames of a moving export are the frames of the picture', async ({ page }) => {
  const result = await page.evaluate(async (recipe) => {
    const { effects, engine, portrait, compare } = window.studio
    const moving = {
      ...recipe,
      nodes: [{ ...recipe.nodes[0], post: [{ id: 'grain', params: { rate: 12 } }] }, recipe.nodes[1], recipe.nodes[2]],
    }
    const merged = effects.parsePicture(moving)
    // As a moving export draws: bitmaps, keeping the sides that stand still.
    const exporter = engine.createRenderer(effects.registry)
    const sides = { owner: 'export', nodes: ['a', 'b', 'ab'] }
    const out: number[] = []
    for (const phase of [0, 0.25, 0.5]) {
      const bitmap = await exporter.renderBitmap(portrait(), merged, { size: 400, phase, sides })
      const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d', { willReadFrequently: true })!
      context.drawImage(bitmap, 0, 0)
      const frame = context.getImageData(0, 0, bitmap.width, bitmap.height)
      bitmap.close()
      const { image } = await engine.createRenderer(effects.registry).render(portrait(), merged, { size: 400, phase })
      out.push(compare(frame, image).differing)
    }
    return out
  }, picture)
  expect(result).toEqual([0, 0, 0])
})

const looks = {
  dither: { id: 'dither', type: 'look', style: { id: 'dither' } },
  halftone: { id: 'halftone', type: 'look', style: { id: 'halftone' } },
  ascii: { id: 'ascii', type: 'look', style: { id: 'ascii', params: { columns: 40 } } },
}
const of = (...nodes: object[]) => ({ version: 2, adjust: { auto: false }, faceDetail: 0, nodes })
const join = (id: string, inputs: [string, string], more: object = {}) => ({ id, type: 'merge', inputs, ...more })

test('a text or SVG of sides without that form is refused before the photo is read, and a text left out is told', async ({ page }) => {
  await page.route('**/job-result/**', (route) => route.fulfill({ status: 200 }))
  const results = await page.evaluate(
    async (recipe) => {
      const { portrait } = window.studio
      await window.studio.headless()
      const { image } = portrait()
      const canvas = new OffscreenCanvas(image.width, image.height)
      canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(image.data), image.width, image.height), 0, 0)
      const photo = URL.createObjectURL(await canvas.convertToBlob())
      const run = (more: object) =>
        window.portraitator.run({ photo, recipe, matte: 'keep', aspect: 'original', size: 400, format: 'png', result: `${location.origin}/job-result`, ...more } as never)
      // A photo that cannot be read, so that only a job refused at once answers.
      return { text: await run({ photo: 'data:,', format: 'text' }), svg: await run({ photo: 'data:,', format: 'svg' }), png: await run({ text: true }) }
    },
    of(looks.dither, looks.halftone, join('m', ['dither', 'halftone'], { mask: { source: 'person' } })),
  )
  expect(results.text.refused).toBe('No side of this merged picture has a text form.')
  expect(results.svg.refused).toBe('No side of this merged picture has an SVG form.')
  expect(results.png.outputs).toMatchObject([{ format: 'png' }])
  expect(results.png.notice).toContain('No side of this merged picture has a text form, so no text was written.')
  expect(results.png.notice).toContain('The photo is not cut out, so the person mask covers everything')
})

test('an SVG without the first input still masks and fades the second, and numbers a side once', async ({ page }) => {
  const made = await page.evaluate(
    async (recipe) => {
      const { effects, engine, output, portrait, compare } = window.studio
      const renderer = engine.createRenderer(effects.registry)
      const photo = portrait()
      const svg = await output.toSvg(renderer, photo, effects.parsePicture(recipe), { size: 400 })
      const drawn = new Image()
      drawn.src = URL.createObjectURL(new Blob([svg.svg], { type: 'image/svg+xml' }))
      await drawn.decode()
      const canvas = new OffscreenCanvas(drawn.width, drawn.height)
      const context = canvas.getContext('2d')!
      context.drawImage(drawn, 0, 0)
      // A gradient without softness from left to right: the left half shows nothing of the second.
      const half = context.getImageData(0, 0, drawn.width / 2 - 2, drawn.height)
      const empty = new ImageData(half.width, half.height)
      return { svg: svg.svg, notice: svg.notice, left: compare(half, empty).differing }
    },
    of(
      looks.dither,
      looks.ascii,
      join('one', ['dither', 'ascii'], { opacity: 0.5, mask: { source: 'gradient', softness: 0 } }),
      join('two', ['one', 'dither']),
    ),
  )
  expect(made.svg).toContain('opacity="0.5"')
  expect(made.svg).toContain('mask="url(#merge-')
  expect(made.left).toBe(0)
  expect(made.notice).toBe('Side 1 (dither) has no SVG form and is left out.')
  expect(made.svg).not.toContain('<desc>')
})
