/** Graphs of nodes, as the renderer draws them. */
import { expect, test, type Page } from '@playwright/test'
import { open } from './support'

test.beforeEach(({ page }) => open(page))

const photo = { id: 'photo', type: 'photo' }
const style = (id: string, input: string, name: string, more: object = {}) => ({ id, type: 'style', input, style: { id: name }, ...more })
const effect = (id: string, input: string, name: string) => ({ id, type: 'effect', input, effect: name })
const merge = (id: string, over: object[], base = 'photo') => ({ id, type: 'merge', inputs: [{ from: base }, ...over] })
const graph = (nodes: object[], more: object = {}) => ({
  version: 3,
  nodes,
  output: (nodes.at(-1) as { id: string }).id,
  ...more,
})

/** Photo, a style, an effect, another style, a merge with the photo and an effect that reads a copy. */
const example = (over: object = { from: 'mosaic', blend: 'screen', opacity: 0.8 }, last = 'bloom') => [
  photo,
  style('ascii', 'photo', 'ascii', { style: { id: 'ascii', params: { columns: 80 } } }),
  effect('grain', 'ascii', 'grain'),
  style('mosaic', 'grain', 'mosaic'),
  merge('both', [over]),
  effect('last', 'both', last),
]

/** Counts the draws of every context from here on, in `window.draws`. */
const countDraws = (page: Page) =>
  page.evaluate(() => {
    const counted = window as unknown as { draws: number }
    counted.draws = 0
    const draw = WebGL2RenderingContext.prototype.drawArrays
    WebGL2RenderingContext.prototype.drawArrays = function (this: WebGL2RenderingContext, ...args) {
      counted.draws++
      draw.apply(this, args)
    }
  })

test('tiles equal the whole frame and a part equals it, with styles on drawn pictures', async ({ page }) => {
  const differing = await page.evaluate(
    async (given) => {
      const { engine, effects, portrait, compare } = window.studio
      const renderer = engine.createRenderer(effects.registry)
      const photo = portrait()
      const picture = effects.parseGraph(given)
      const out: number[] = []
      for (const size of [333, 900, 2600]) {
        const whole = await renderer.render(photo, picture, { size, tileSize: 4096 })
        const tiled = await renderer.render(photo, picture, { size, tileSize: 256 })
        out.push(compare(whole.image, tiled.image).differing)
      }
      const region = { x: 120, y: 200, width: 300, height: 250 }
      const part = await renderer.render(photo, picture, { size: 900, region })
      const { image } = await renderer.render(photo, picture, { size: 900 })
      const cut = new Uint8ClampedArray(region.width * region.height * 4)
      for (let y = 0; y < region.height; y++) {
        const from = ((region.y + y) * image.width + region.x) * 4
        cut.set(image.data.subarray(from, from + region.width * 4), y * region.width * 4)
      }
      out.push(compare(part.image, { ...region, data: cut }).differing)
      return out
    },
    graph(example()),
  )
  expect(differing).toEqual([0, 0, 0, 0])
})

test('where the mask shows one input alone, it is that input as its own picture', async ({ page }) => {
  const results = await page.evaluate(
    async ({ nodes, both }) => {
      const { engine, effects, portrait, compare } = window.studio
      const renderer = engine.createRenderer(effects.registry)
      const photo = portrait()
      const drawn = async (output: string, list: object[]) =>
        (await renderer.render(photo, effects.parseGraph({ version: 3, nodes: list, output }), { size: 500 })).image
      const merged = await drawn('both', both)
      const own = await drawn('mosaic', nodes)
      const plain = await drawn('photo', nodes)
      const half = (from: number, to: number, { width, height, data }: ImageData) => {
        const part = new Uint8ClampedArray((to - from) * height * 4)
        for (let y = 0; y < height; y++) part.set(data.subarray((y * width + from) * 4, (y * width + to) * 4), y * (to - from) * 4)
        return { width: to - from, height, data: part }
      }
      const middle = merged.width / 2
      const resampled = engine.resample(photo.image, merged.width, merged.height)
      return {
        first: compare(half(0, middle - 2, merged), half(0, middle - 2, plain)).differing,
        second: compare(half(middle + 2, merged.width, merged), half(middle + 2, merged.width, own)).differing,
        apart: compare(own, plain).differing,
        // The photo node is the photo itself, whole.
        photo: compare(plain, resampled).mean,
      }
    },
    {
      nodes: example(),
      both: [
        ...example().slice(0, 4),
        { id: 'mask', type: 'mask', source: 'gradient', softness: 0 },
        merge('both', [{ from: 'mosaic', mask: 'mask' }]),
      ],
    },
  )
  expect([results.first, results.second]).toEqual([0, 0])
  expect(results.apart).toBeGreaterThan(10_000)
  expect(results.photo).toBeLessThan(3)
})

test('a style reads a drawn picture as it is: its colors, what is clear of it and the person', async ({ page }) => {
  const results = await page.evaluate(
    async ({ photoNode }) => {
      const { engine, effects, portrait } = window.studio
      const renderer = engine.createRenderer(effects.registry)
      const photo = portrait()
      const clear = { backdrop: 'transparent' }
      const flat = { color: { mode: 'photo', background: '#000000', ink: '#FFFFFF' }, adjust: { auto: false } }
      const drawn = async (nodes: object[], output: string) =>
        (await renderer.render(photo, effects.parseGraph({ version: 3, nodes, output }), { size: 400 })).image
      /** A second style over a transparent one, and one over a duotone photo in the photo's colors. */
      const twice = await drawn(
        [
          photoNode,
          { id: 'a', type: 'style', input: 'photo', style: { id: 'halftone' }, ...clear },
          { id: 'b', type: 'style', input: 'a', style: { id: 'pixel' }, ...clear },
        ],
        'b',
      )
      const tinted = await drawn(
        [
          photoNode,
          { id: 'tint', type: 'effect', input: 'photo', effect: 'duotone', params: { shadows: '#00FF00', lights: '#00FF00' } },
          { id: 'p', type: 'style', input: 'tint', style: { id: 'pixel' }, color: flat.color },
        ],
        'p',
      )
      /** An opaque drawn picture is still cut to the person, as the photo is. */
      const cut = await drawn(
        [
          photoNode,
          { id: 'g', type: 'effect', input: 'photo', effect: 'grain' },
          { id: 'p', type: 'style', input: 'g', style: { id: 'pixel' }, ...clear },
        ],
        'p',
      )
      const person = engine.resample(engine.cutout(photo), twice.width, twice.height).data
      let outside = 0
      let inside = 0
      let background = 0
      for (let i = 3; i < person.length; i += 4) {
        if (person[i] === 0 && twice.data[i]! > 0) outside++
        if (person[i] === 0 && cut.data[i]! > 0) background++
        if (person[i] === 255 && twice.data[i]! > 0) inside++
      }
      const middle = (tinted.width * Math.round(tinted.height * 0.45) + tinted.width / 2) * 4
      return { outside, inside, background, color: [...tinted.data.slice(middle, middle + 3)] }
    },
    { photoNode: photo },
  )
  // A mark's square reaches a little past the outline, as over the photo.
  expect(results.outside).toBeLessThan(1500)
  expect(results.inside).toBeGreaterThan(10_000)
  expect(results.background).toBeLessThan(1500)
  const [red, green, blue] = results.color
  expect(green).toBeGreaterThan(150)
  expect(Math.max(red!, blue!)).toBeLessThan(60)
})

test('a moving style over a moving style loops without a seam, frames in any order', async ({ page }) => {
  const results = await page.evaluate(
    async (given) => {
      const { engine, effects, portrait, compare } = window.studio
      const renderer = engine.createRenderer(effects.registry)
      const photo = portrait()
      const picture = effects.parseGraph(given)
      const at = async (phase: number) => (await renderer.render(photo, picture, { size: 300, phase })).image
      const [start, mid, end] = [await at(0), await at(0.4), await at(1)]
      const again = await at(0.4)
      return { seam: compare(start, end).differing, moved: compare(start, mid).differing, order: compare(mid, again).differing }
    },
    graph(
      [
        photo,
        style('rain', 'photo', 'falling-code'),
        style('top', 'rain', 'mosaic', { motion: [{ id: 'shimmer' }] }),
      ],
      { seconds: 2 },
    ),
  )
  expect(results.seam).toBe(0)
  expect(results.order).toBe(0)
  expect(results.moved).toBeGreaterThan(500)
})

test('a recipe opened as a graph, and a graph that a recipe can say, draw the recipe’s pixels', async ({ page }) => {
  const differing = await page.evaluate(async () => {
    const { effects, engine, portrait, compare } = window.studio
    const renderer = engine.createRenderer(effects.registry)
    const photo = portrait()
    const merged = effects.parsePicture({
      version: 2,
      nodes: [
        { id: 'l', type: 'look', style: { id: 'ascii' }, post: [{ id: 'grain' }], backdrop: 'transparent' },
        { id: 'r', type: 'look', style: { id: 'dither' }, texts: [{ content: 'over' }] },
        { id: 'm', type: 'merge', inputs: ['l', 'r'], mask: { source: 'light' }, post: [{ id: 'bloom' }] },
      ],
    })
    const single = effects.parsePicture({ version: 1, style: { id: 'ascii' }, texts: [{ content: 'a', into: true }], post: [{ id: 'vignette' }] })
    const out: number[] = []
    for (const recipe of [merged, single]) {
      const { image } = await renderer.render(photo, recipe, { size: 500 })
      const opened = await renderer.render(photo, effects.graphOf(recipe), { size: 500 })
      out.push(compare(image, opened.image).differing)
    }
    return out
  })
  expect(differing).toEqual([0, 0])
})

test('the screen gets the pixels of the export, and only what changed is drawn again', async ({ page }) => {
  await countDraws(page)
  const results = await page.evaluate(
    async ({ first, later, earlier }) => {
      const { engine, effects, portrait, compare } = window.studio
      const counted = window as unknown as { draws: number }
      const renderer = engine.createRenderer(effects.registry)
      const photo = portrait()
      const nodes = (first.nodes as { id: string }[]).map(({ id }) => id)
      const read = (bitmap: ImageBitmap) => {
        const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d', { willReadFrequently: true })!
        context.drawImage(bitmap, 0, 0)
        bitmap.close()
        return context.getImageData(0, 0, context.canvas.width, context.canvas.height)
      }
      const draws: number[] = []
      const differing: number[] = []
      for (const given of [first, first, later, earlier]) {
        const picture = effects.parseGraph(given)
        counted.draws = 0
        const shown = read(await renderer.renderBitmap(photo, picture, { size: 400, sides: { owner: 'flow', nodes } }))
        draws.push(counted.draws)
        const fresh = engine.createRenderer(effects.registry)
        differing.push(compare(shown, (await fresh.render(photo, picture, { size: 400 })).image).differing)
        fresh.dispose()
      }
      const kept = renderer.keptSideBytes
      ;(await renderer.renderBitmap(photo, effects.parseRecipe({ version: 1, style: { id: 'ascii' } }), { size: 400, sides: { owner: 'flow', nodes: [] } })).close()
      return { draws, differing, kept, after: renderer.keptSideBytes }
    },
    {
      // Opaque pictures throughout, which read back from a canvas without rounding.
      first: graph(example()),
      later: graph(example({ from: 'mosaic', blend: 'screen', opacity: 0.8 }, 'vignette')),
      earlier: graph(example().map((node) => (node.id === 'grain' ? effect('grain', 'ascii', 'vignette') : node))),
    },
  )
  expect(results.differing).toEqual([0, 0, 0, 0])
  const [all, again, later, earlier] = results.draws
  // The finished picture is only put on the canvas.
  expect(again).toBe(1)
  // The last effect alone takes fewer draws than a change that the style and the merge take up.
  expect(later).toBeLessThan(earlier!)
  expect(earlier).toBeLessThan(all!)
  expect(results.kept).toBeGreaterThan(1_000_000)
  expect(results.after).toBe(0)
})

test('an image lies where its node puts it, and is left out without its picture', async ({ page }) => {
  const results = await page.evaluate(
    async (nodes) => {
      const { effects, engine, portrait, compare } = window.studio
      const renderer = engine.createRenderer(effects.registry)
      const photo = portrait()
      const data = new Uint8ClampedArray(100 * 100 * 4)
      for (let i = 0; i < data.length; i += 4) data.set([255, 0, 0, 255], i)
      const pictures = { sand: { width: 100, height: 100, data } }
      const picture = effects.parseGraph({ version: 3, nodes, output: 'i' })
      const { image } = await renderer.render({ ...photo, pictures }, picture, { size: 500 })
      const at = (x: number, y: number) => [...image.data.slice((y * image.width + x) * 4, (y * image.width + x) * 4 + 4)]
      const merged = effects.parseGraph({ version: 3, nodes, output: 'm' })
      const without = await renderer.render(photo, merged, { size: 500 })
      const plain = await renderer.render(photo, effects.parseGraph({ version: 3, nodes, output: 'photo' }), { size: 500 })
      return {
        // 400 × 500 pixels: whole inside it at half the width, the square is 200 wide around the point.
        inside: [at(100, 125), at(60, 85)],
        outside: [at(220, 125), at(100, 240)],
        left: compare(without.image, plain.image).differing,
      }
    },
    [photo, { id: 'i', type: 'image', picture: 'sand', fit: 'contain', x: 0.25, y: 0.25, size: 0.5 }, merge('m', [{ from: 'i' }])],
  )
  expect(results.inside).toEqual([[255, 0, 0, 255], [255, 0, 0, 255]])
  expect(results.outside.map((pixel) => pixel[3])).toEqual([0, 0])
  expect(results.left).toBe(0)
})

test('a graph too large for a size is refused before anything of it is drawn', async ({ page }) => {
  await countDraws(page)
  /** Each merge lies on a picture of its own, inside the next one: every level holds one more. */
  const nodes: object[] = [photo, style('a', 'photo', 'ascii')]
  for (let i = 1; i <= 8; i++) {
    nodes.push(effect(`g${i}`, 'photo', 'grain'), merge(`m${i}`, [{ from: i === 1 ? 'a' : `m${i - 1}` }], `g${i}`))
  }
  const results = await page.evaluate(async (given) => {
    const { effects, engine, portrait } = window.studio
    const counted = window as unknown as { draws: number }
    const renderer = engine.createRenderer(effects.registry)
    const picture = effects.parseGraph(given)
    counted.draws = 0
    const refused = await renderer.render(portrait(), picture, { size: 8192 }).then(
      () => undefined,
      (error: Error) => error.message,
    )
    const draws = counted.draws
    const { image } = await renderer.render(portrait(), picture, { size: 600 })
    return { refused, draws, small: image.height }
  }, graph(nodes))
  expect(results.refused).toContain('and a rendering may take 1536 MB')
  expect(results.draws).toBe(0)
  expect(results.small).toBe(600)
})

test('texts, adjustments and light masks take a drawn picture as well as the photo', async ({ page }) => {
  const results = await page.evaluate(
    async (nodes) => {
      const { effects, portrait, compare } = window.studio
      const renderer = window.studio.engine.createRenderer(effects.registry)
      const photo = portrait()
      const drawn = async (output: string, size = 600, tileSize = 4096) =>
        (await renderer.render(photo, effects.parseGraph({ version: 3, nodes, output }), { size, tileSize })).image
      const [both, lettered, darker, masked] = [await drawn('both'), await drawn('text'), await drawn('dark'), await drawn('masked')]
      let light = 0
      let dim = 0
      for (let i = 0; i < both.data.length; i += 4) {
        light += both.data[i]!
        dim += darker.data[i]!
      }
      return {
        text: compare(both, lettered).differing,
        dimmed: light - dim,
        masked: [compare(masked, darker).differing, compare(masked, both).differing],
        tiles: compare(await drawn('masked', 2400), await drawn('masked', 2400, 256)).differing,
      }
    },
    [
      ...example().slice(0, 5),
      { id: 'text', type: 'text', input: 'both', text: { content: 'HELLO', size: 0.2 } },
      { id: 'dark', type: 'adjust', input: 'both', adjust: { auto: false, brightness: -0.4 } },
      // Where the darker picture is light, it lies over the other.
      { id: 'light', type: 'mask', input: 'dark', source: 'light', softness: 0 },
      merge('masked', [{ from: 'dark', mask: 'light' }], 'both'),
    ],
  )
  expect(results.text).toBeGreaterThan(1000)
  expect(results.dimmed).toBeGreaterThan(1_000_000)
  expect(Math.min(...results.masked)).toBeGreaterThan(1000)
  expect(results.tiles).toBe(0)
})

test('rendering a graph again leaves nothing more on the graphics processor', async ({ page }) => {
  const live = await page.evaluate(async (given) => {
    const { effects, engine, portrait } = window.studio
    const held = new Set<WebGLTexture>()
    const { createTexture, deleteTexture } = WebGL2RenderingContext.prototype
    WebGL2RenderingContext.prototype.createTexture = function (this: WebGL2RenderingContext) {
      const texture = createTexture.call(this)
      held.add(texture)
      return texture
    }
    WebGL2RenderingContext.prototype.deleteTexture = function (this: WebGL2RenderingContext, texture) {
      held.delete(texture!)
      deleteTexture.call(this, texture)
    }
    const renderer = engine.createRenderer(effects.registry)
    const photo = portrait()
    const picture = effects.parseGraph(given)
    const counts: number[] = []
    for (let i = 0; i < 3; i++) {
      await renderer.render(photo, picture, { size: 500 })
      counts.push(held.size)
    }
    return counts
  }, graph(example()))
  expect(live[2]).toBe(live[1])
})

test('the page of the command line draws a graph as the renderer does, with its picture, and writes what text it can', async ({ page }) => {
  const posted = new Map<string, Buffer>()
  await page.route('**/job-result/**', (route) => {
    const name = new URL(route.request().url()).pathname.split('/').at(-1)!
    // The first of a name stays: a later run writes the same names.
    if (!posted.has(name)) posted.set(name, route.request().postDataBuffer()!)
    return route.fulfill({ status: 200 })
  })
  const nodes = [
    ...example().slice(0, 5),
    { id: 'sand', type: 'image', picture: 'sand' },
    merge('textured', [{ from: 'sand', blend: 'multiply' }], 'both'),
    { id: 'out', type: 'export', input: 'textured', name: 'Sand' },
  ]
  const results = await page.evaluate(async (given) => {
    const { effects, engine, portrait } = window.studio
    const { decodeImage, subjectCrop, importedProvider } = await window.studio.headless()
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
    const sand = await file(300, 200, (context) => {
      for (let i = 0; i < 60; i++) {
        context.fillStyle = `hsl(40 50% ${30 + (i % 50)}%)`
        context.fillRect((i * 61) % 300, (i * 37) % 200, 50, 30)
      }
    })
    const run = (format: 'png' | 'text', images?: Record<string, string>) =>
      window.portraitator.run({
        photo: URL.createObjectURL(photo),
        mask: URL.createObjectURL(cut),
        aspect: '4:5',
        recipe: given,
        ...(images && { images }),
        size: 1200,
        format,
        result: `${location.origin}/job-result`,
      })
    const png = await run('png', { sand: URL.createObjectURL(sand) })
    const signal = new AbortController().signal
    const decoded = await decodeImage(photo)
    const subject = await importedProvider(cut).mask(decoded, signal)
    const alpha = new Uint8ClampedArray(decoded.data)
    subject.data.forEach((value, i) => (alpha[i * 4 + 3] = (alpha[i * 4 + 3]! * value) / 255))
    const crop = subjectCrop(new ImageData(alpha, decoded.width, decoded.height), '4:5')
    const faces = await window.studio.detectFaces(decoded, signal)
    const own = await engine.createRenderer(effects.registry).render(
      { image: decoded, mask: subject, faces, crop, pictures: { sand: await decodeImage(sand) } },
      effects.parseGraph(given),
      { size: 1200 },
    )
    const without = await run('png')
    const text = await run('text', { sand: URL.createObjectURL(sand) })
    return { png, without, text, own: await window.studio.png(own.image) }
  }, graph(nodes))
  expect(results.png.refused).toBeUndefined()
  expect(results.png.outputs.map(({ name, style }) => [name, style])).toEqual([['sand', 'graph']])
  expect(results.without.notice).toContain('so it is left out')
  expect(results.text.notice).toContain('one style drawn from the photo')
  expect(posted.get('sand.text')!.toString().split('\n').length).toBeGreaterThan(20)
  const differing = await page.evaluate(
    async ([cli, own]) => window.studio.compare(await window.studio.load(cli), await window.studio.load(own)).differing,
    [posted.get('sand.png')!.toString('base64'), results.own] as const,
  )
  expect(differing).toBe(0)
})

test('two chains of texts on the photo that share their first one are kept apart', async ({ page }) => {
  const differing = await page.evaluate(async () => {
    const { effects, engine, portrait, compare } = window.studio
    const text = (id: string, input: string, y: number) => ({ id, type: 'text', input, text: { content: id, size: 0.2, y } })
    const nodes = [
      { id: 'photo', type: 'photo' },
      text('ONE', 'photo', 0.2),
      text('TWO', 'ONE', 0.8),
      { id: 'm', type: 'merge', inputs: [{ from: 'ONE' }, { from: 'TWO', opacity: 0.5 }] },
    ]
    const picture = effects.parseGraph({ version: 3, nodes, output: 'm' })
    const photo = portrait()
    const renderer = engine.createRenderer(effects.registry)
    const sides = { owner: 'flow', nodes: nodes.map(({ id }) => id) }
    const bitmap = await renderer.renderBitmap(photo, picture, { size: 400, sides })
    const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d', { willReadFrequently: true })!
    context.drawImage(bitmap, 0, 0)
    const { image } = await engine.createRenderer(effects.registry).render(photo, picture, { size: 400 })
    return compare(context.getImageData(0, 0, bitmap.width, bitmap.height), image).differing
  })
  expect(differing).toBe(0)
})

test('a kept drawing is drawn again when a color of its gradient changes', async ({ page }) => {
  const differing = await page.evaluate(async () => {
    const { effects, engine, portrait, compare } = window.studio
    const picture = (from: string) =>
      effects.parseGraph({
        version: 3,
        nodes: [
          { id: 'photo', type: 'photo' },
          { id: 'a', type: 'style', input: 'photo', style: { id: 'ascii' }, backdrop: 'gradient', backdropGradient: { from } },
          { id: 'b', type: 'style', input: 'a', style: { id: 'mosaic' }, area: 'all' },
        ],
        output: 'b',
      })
    const photo = portrait()
    const renderer = engine.createRenderer(effects.registry)
    const sides = { owner: 'flow', nodes: ['photo', 'a', 'b'] }
    const shown = async (from: string) => {
      const bitmap = await renderer.renderBitmap(photo, picture(from), { size: 300, sides })
      const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d', { willReadFrequently: true })!
      context.drawImage(bitmap, 0, 0)
      return context.getImageData(0, 0, bitmap.width, bitmap.height)
    }
    const red = await shown('#FF0000')
    return compare(red, await shown('#00FF00')).differing
  })
  expect(differing).toBeGreaterThan(1000)
})

/** A chain of effects that each read a copy of what is under them, from the photo or a style. */
const chain = (length: number, names: readonly string[], head: object[] = []) => {
  const nodes: object[] = [photo, ...head]
  for (let i = 1; i <= length; i++) nodes.push(effect(`e${i}`, (nodes.at(-1) as { id: string }).id, names[i % names.length]!))
  return nodes
}

test('the draws grow with the length of a chain of effects that read copies, and no faster', async ({ page }) => {
  await countDraws(page)
  const counts = await page.evaluate(
    async (graphs) => {
      const { effects, engine, portrait } = window.studio
      const counted = window as unknown as { draws: number }
      const results: number[][] = []
      for (const given of graphs) {
        const renderer = engine.createRenderer(effects.registry)
        const picture = effects.parseGraph(given)
        const sides = { owner: 'flow', nodes: given.nodes.map((node) => (node as { id: string }).id) }
        counted.draws = 0
        await renderer.render(portrait(), picture, { size: 400 })
        const exported = counted.draws
        counted.draws = 0
        ;(await renderer.renderBitmap(portrait(), picture, { size: 600, sides, preview: true })).close()
        results.push([exported, counted.draws])
      }
      return results
    },
    [4, 8, 12].map((length) => graph(chain(length, ['kaleidoscope', 'bloom']))),
  )
  for (const each of [0, 1]) {
    const [four, eight, twelve] = counts.map((count) => count[each]!)
    expect(twelve! - eight!).toBeLessThanOrEqual(eight! - four!)
  }
})

/** Keeps in `window.textures` the bytes of the textures that exist, and in `window.most` their most. */
const countBytes = (page: Page) =>
  page.evaluate(() => {
    const counted = window as unknown as { textures: number; most: number }
    counted.textures = counted.most = 0
    const proto = WebGL2RenderingContext.prototype
    const sizes = new WeakMap<WebGLTexture, number>()
    const image = proto.texImage2D as (...args: unknown[]) => void
    proto.texImage2D = function (this: WebGL2RenderingContext, ...args: unknown[]) {
      const texture = this.getParameter(this.TEXTURE_BINDING_2D) as WebGLTexture
      if (args[1] === 0) {
        const bytes = (args[3] as number) * (args[4] as number) * (args[2] === this.R8 ? 1 : 4)
        counted.textures += bytes - (sizes.get(texture) ?? 0)
        counted.most = Math.max(counted.most, counted.textures)
        sizes.set(texture, bytes)
      }
      image.apply(this, args)
    } as typeof proto.texImage2D
    const remove = proto.deleteTexture
    proto.deleteTexture = function (this: WebGL2RenderingContext, texture) {
      if (texture) counted.textures -= sizes.get(texture) ?? 0
      if (texture) sizes.delete(texture)
      remove.call(this, texture)
    }
  })

test('a long graph holds about what its cost says, and not a picture for every node', async ({ page }) => {
  await countBytes(page)
  const head = [style('a', 'photo', 'ascii')]
  /** Effects under a style, which is read of a picture drawn at another size than the one asked. */
  const read = [...chain(60, ['grain'], head), style('b', 'e60', 'mosaic')]
  const graphs = { chain: graph(chain(60, ['grain'], head)), read: graph(read) }
  const results = await page.evaluate(async (graphs) => {
    const { effects, engine, portrait } = window.studio
    const counted = window as unknown as { textures: number; most: number }
    const found: Record<string, { cost: number; exported: number; shown: number }> = {}
    for (const [name, given] of Object.entries(graphs)) {
      const renderer = engine.createRenderer(effects.registry)
      const picture = effects.parseGraph(given)
      const photo = portrait()
      const cost = await renderer.cost(photo, picture, { size: 2048 })
      counted.most = counted.textures
      const before = counted.textures
      await renderer.render(photo, picture, { size: 2048 })
      const exported = counted.most - before
      counted.most = counted.textures
      const sides = { owner: 'flow', nodes: given.nodes.map((node) => (node as { id: string }).id) }
      const from = counted.textures
      ;(await renderer.renderBitmap(photo, picture, { size: 2048, sides })).close()
      found[name] = { cost, exported, shown: counted.most - from }
      renderer.dispose()
    }
    return found
  }, graphs)
  const megabytes = (value: number) => Math.round(value / 1024 / 1024)
  console.log(Object.entries(results).map(([name, each]) => `${name}: ${Object.entries(each).map(([key, value]) => `${key} ${megabytes(value)} MB`).join(', ')}`).join('; '))
  /** What a drawing takes to make beside what is counted: tiles, cells, masks and uploads. */
  const working = 128 * 1024 * 1024
  for (const { cost, exported, shown } of Object.values(results)) {
    // Sixty drawings of this size would be 800 MB: the cost itself must not count them.
    expect(cost).toBeLessThanOrEqual(working)
    expect(exported).toBeLessThanOrEqual(cost + working)
    // The screen also keeps drawings for the next one, up to their budget.
    expect(shown).toBeLessThanOrEqual(Math.max(cost, 384 * 1024 * 1024) + working)
  }
})

test('an adjust node brings out the faces with no style behind it', async ({ page }) => {
  const differing = await page.evaluate(async () => {
    const { effects, engine, portrait, compare } = window.studio
    const renderer = engine.createRenderer(effects.registry)
    const point = (x: number, y: number) => ({ x, y })
    const box = { x: 200, y: 150, width: 200, height: 220 }
    const face = { box, score: 1, eyes: [point(250, 220), point(350, 220)] as const, mouth: point(300, 320) }
    const photo = { ...portrait(), faces: [face] }
    const draw = async (faceDetail: number, more: object[] = []) => {
      const nodes = [{ id: 'photo', type: 'photo' }, { id: 'adj', type: 'adjust', input: 'photo', faceDetail }, ...more]
      const picture = effects.parseGraph({ version: 3, nodes, output: (nodes.at(-1) as { id: string }).id })
      return (await renderer.render(photo, picture, { size: 600 })).image
    }
    const grain = [{ id: 'g', type: 'effect', input: 'adj', effect: 'vignette' }]
    return [compare(await draw(0), await draw(1)).differing, compare(await draw(0, grain), await draw(1, grain)).differing]
  })
  expect(Math.min(...differing)).toBeGreaterThan(100)
})

test('a picture name that no one gave is not found among what every object has', async ({ page }) => {
  const message = await page.evaluate(async () => {
    const { effects, engine, portrait } = window.studio
    const picture = effects.parseGraph({ version: 3, nodes: [{ id: 'i', type: 'image', picture: 'toString' }], output: 'i' })
    return engine
      .createRenderer(effects.registry)
      .render({ ...portrait(), pictures: {} }, picture, { size: 300 })
      .then(
        () => 'drawn',
        (error: Error) => error.message,
      )
  })
  expect(message).toContain('needs the picture')
})

test('a style on a picture of its own covers all of it, and one on the photo alone keeps to the person', async ({ page }) => {
  const results = await page.evaluate(async () => {
    const { effects, engine, portrait } = window.studio
    const renderer = engine.createRenderer(effects.registry)
    const sand = new ImageData(400, 500)
    for (let i = 0; i < sand.data.length; i += 4) sand.data.set([200, 170, (i / 4) % 400 > 200 ? 120 : 90, 255], i)
    // Clear down one side, which the style leaves clear.
    for (let y = 0; y < 500; y++) for (let x = 0; x < 100; x++) sand.data[(y * 400 + x) * 4 + 3] = 0
    const corner = async (nodes: object[]) => {
      const picture = effects.parseGraph({ version: 3, nodes, output: (nodes.at(-1) as { id: string }).id })
      const { image } = await renderer.render({ ...portrait(), pictures: { sand } }, picture, { size: 500 })
      const opaque = (from: number, to: number) => {
        let count = 0
        for (let y = 0; y < 60; y++) for (let x = from; x < to; x++) if (image.data[(y * image.width + x) * 4 + 3]! > 0) count++
        return count
      }
      return { clear: opaque(0, 60), corner: opaque(image.width - 60, image.width) }
    }
    const style = (input: string) => ({ id: 's', type: 'style', input, style: { id: 'mosaic' }, backdrop: 'transparent' })
    const image = { id: 'sand', type: 'image', picture: 'sand' }
    const grain = (input: string) => ({ id: 'g', type: 'effect', input, effect: 'grain' })
    const photo = { id: 'photo', type: 'photo' }
    return {
      own: await corner([image, style('sand')]),
      mixed: await corner([photo, image, { id: 'm', type: 'merge', inputs: [{ from: 'photo', opacity: 0.5 }, { from: 'sand' }] }, style('m')]),
      alone: await corner([photo, grain('photo'), style('g')]),
    }
  })
  expect(results.own.corner).toBeGreaterThan(3000)
  expect(results.own.clear).toBe(0)
  expect(results.mixed.corner).toBeGreaterThan(3000)
  expect(results.alone.corner).toBe(0)
})

test('a second wire from a node leaves its pixels as they were, for texts and effects of every scope', async ({ page }) => {
  const results = await page.evaluate(async () => {
    const { effects, engine, portrait, compare } = window.studio
    const renderer = engine.createRenderer(effects.registry)
    const head = [
      { id: 'photo', type: 'photo' },
      { id: 'a', type: 'style', input: 'photo', style: { id: 'ascii' } },
    ]
    const draw = async (nodes: object[], output: string) =>
      (await renderer.render(portrait(), effects.parseGraph({ version: 3, nodes, output }), { size: 500 })).image
    const takers = {
      'a text in the photo': { type: 'text', text: { content: 'IN', size: 0.3, into: true, effects: true } },
      'a text on top': { type: 'text', text: { content: 'ON', size: 0.3 } },
      ...Object.fromEntries(
        ['all', 'subject', 'background'].map((scope) => [`an effect on ${scope}`, { type: 'effect', effect: 'grain', scope }]),
      ),
      'a bloom': { type: 'effect', effect: 'bloom' },
    }
    const differing: [string, number, number][] = []
    for (const [name, taker] of Object.entries(takers)) {
      const node = { id: 't', input: 'a', ...taker }
      // A second wire from the style, and one from the node on it.
      const other = { id: 'o', type: 'effect', input: 't', effect: 'vignette' }
      const merge = { id: 'm', type: 'merge', inputs: [{ from: 'a' }, { from: 'o' }] }
      const own = compare(await draw([...head, node], 't'), await draw([...head, node, other, merge], 't')).differing
      const style = compare(await draw(head, 'a'), await draw([...head, node, other, merge], 'a')).differing
      // Read through a merge that shows the node alone.
      const through = { id: 'n', type: 'merge', inputs: [{ from: 'a', opacity: 0 }, { from: 't' }] }
      const seen = compare(await draw([...head, node], 't'), await draw([...head, node, through], 'n')).differing
      differing.push([name, own + style, seen])
    }
    return differing
  })
  expect(results.filter(([, own, seen]) => own || seen)).toEqual([])
})

test('an input of a merge that is faded or masked lies on nothing when it is the only one', async ({ page }) => {
  const alphas = await page.evaluate(async () => {
    const { effects, engine, portrait } = window.studio
    const renderer = engine.createRenderer(effects.registry)
    const middle = async (input: object) => {
      const nodes = [{ id: 'photo', type: 'photo' }, { id: 'p', type: 'mask', source: 'person' }, { id: 'm', type: 'merge', inputs: [input] }]
      const { image } = await renderer.render(portrait(), effects.parseGraph({ version: 3, nodes, output: 'm' }), { size: 500 })
      const alpha = (x: number, y: number) => image.data[(y * image.width + x) * 4 + 3]!
      return [alpha(3, 3), alpha(image.width >> 1, image.height >> 1)]
    }
    return { faded: await middle({ from: 'photo', opacity: 0.5 }), masked: await middle({ from: 'photo', mask: 'p' }) }
  })
  expect(alphas.faded).toEqual([128, 128])
  expect(alphas.masked).toEqual([0, 255])
})

test('a light mask over a picture that moves is read again when the loop gets another length', async ({ page }) => {
  const differing = await page.evaluate(async () => {
    const { effects, engine, portrait, compare } = window.studio
    const picture = (seconds: number) =>
      effects.parseGraph({
        version: 3,
        seconds,
        nodes: [
          { id: 'photo', type: 'photo' },
          { id: 'a', type: 'style', input: 'photo', style: { id: 'ascii' } },
          // On the photo itself: a step whose settings do not hold the loop's length.
          { id: 'g', type: 'effect', input: 'photo', effect: 'grain', params: { amount: 1, rate: 12 } },
          { id: 'light', type: 'mask', source: 'light', softness: 0, input: 'g' },
          { id: 'm', type: 'merge', inputs: [{ from: 'photo' }, { from: 'a', mask: 'light' }] },
        ],
        output: 'm',
      })
    const sides = { owner: 'flow', nodes: ['photo', 'a', 'g', 'light', 'm'] }
    const options = { size: 300, sides, phase: 0.3, preview: true }
    const renderer = engine.createRenderer(effects.registry)
    // One photo throughout: what is kept is kept for it.
    const photo = portrait()
    const shown = async (from: ReturnType<typeof engine.createRenderer>, seconds: number) => {
      const bitmap = await from.renderBitmap(photo, picture(seconds), options)
      const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d', { willReadFrequently: true })!
      context.drawImage(bitmap, 0, 0)
      return context.getImageData(0, 0, bitmap.width, bitmap.height)
    }
    await renderer.renderBitmap(photo, picture(2), options)
    const kept = await shown(renderer, 7)
    return compare(kept, await shown(engine.createRenderer(effects.registry), 7)).differing
  })
  expect(differing).toBe(0)
})

test('two chains of texts share a kept drawing until both have had it', async ({ page }) => {
  const made = await page.evaluate(async () => {
    const { effects, engine, portrait } = window.studio
    let contexts = 0
    const get = OffscreenCanvas.prototype.getContext
    OffscreenCanvas.prototype.getContext = function (this: OffscreenCanvas, ...args: unknown[]) {
      if (args[0] === 'webgl2') contexts++
      return (get as (...args: unknown[]) => unknown).apply(this, args)
    } as typeof get
    const picture = (words: string, amount: number) => {
      const text = (id: string, content: string) => ({ id, type: 'text', input: 'photo', text: { content, size: 0.2 } })
      // Drawings enough between the two that the first is trimmed away, unless it is still held.
      const chain = Array.from({ length: 43 }, (_, i) => ({ id: `g${i}`, type: 'effect', input: i ? `g${i - 1}` : 'photo', effect: 'grain', params: { amount } }))
      const nodes = [
        { id: 'photo', type: 'photo' },
        text('one', words),
        text('two', `${words} ${words}`),
        ...chain,
        { id: 'm', type: 'merge', inputs: [{ from: 'one' }, { from: 'g42', opacity: 0.5 }, { from: 'two', opacity: 0.5 }] },
      ]
      return { picture: effects.parseGraph({ version: 3, nodes, output: 'm' }), sides: { owner: 'flow', nodes: nodes.map(({ id }) => id) } }
    }
    const photo = portrait()
    const renderer = engine.createRenderer(effects.registry)
    for (const [words, amount] of [['A', 0.3], ['B', 0.6]] as const) {
      const { picture: given, sides } = picture(words, amount)
      ;(await renderer.renderBitmap(photo, given, { size: 2048, sides })).close()
    }
    return contexts
  })
  // A drawing released too soon fails the picture, which is then drawn again on a new context.
  expect(made).toBe(1)
})

test('pictures come in the order asked, and a refused graph leaves the queue going', async ({ page }) => {
  const results = await page.evaluate(async () => {
    const { effects, engine, portrait } = window.studio
    const parse = (nodes: object[]) => effects.parseGraph({ version: 3, nodes, output: (nodes.at(-1) as { id: string }).id })
    const photo = { id: 'photo', type: 'photo' }
    const grain = (id: string, input: string) => ({ id, type: 'effect', input, effect: 'grain' })
    const long: object[] = [photo]
    for (let i = 0; i < 60; i++) long.push(grain(`g${i}`, i ? `g${i - 1}` : 'photo'))
    const large: object[] = [photo, { id: 'm0', type: 'effect', input: 'photo', effect: 'grain' }]
    for (let i = 1; i <= 8; i++) {
      large.push(grain(`g${i}`, 'photo'), { id: `m${i}`, type: 'merge', inputs: [{ from: `g${i}` }, { from: `m${i - 1}` }] })
    }
    const renderer = engine.createRenderer(effects.registry)
    const order: string[] = []
    const draw = (name: string, nodes: object[], size: number) =>
      renderer.renderBitmap(portrait(), parse(nodes), { size }).then(
        () => order.push(name),
        () => order.push(`${name} refused`),
      )
    await Promise.all([draw('long', long, 600), draw('refused', large, 8192), draw('short', [photo, grain('g', 'photo')], 300)])
    return order
  })
  expect(results).toEqual(['long', 'refused refused', 'short'])
})

/** A graph as copying and pasting makes them: nodes again with their wires, shared ones, masks. */
function generated(seed: number) {
  let state = seed
  const random = (below: number) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return Math.floor((state / 2 ** 32) * below)
  }
  const pick = <T,>(from: readonly T[]) => from[random(from.length)]!
  type Node = Record<string, unknown> & { id: string; type: string }
  const nodes: Node[] = [{ id: 'photo', type: 'photo' }]
  /** The nodes that give a picture. */
  const pictures = ['photo']
  let styles = 0
  let next = 0
  const add = (node: Record<string, unknown> & { type: string }, picture = true) => {
    const id = `n${++next}`
    nodes.push({ ...node, id })
    if (picture) pictures.push(id)
    return id
  }
  /** Few inputs to choose from, so that nodes with the same content arise. */
  const input = () => (random(2) ? pick(pictures.slice(0, 3)) : pick(pictures))
  for (let i = 0; i < 14; i++) {
    const kind = pick(['effect', 'effect', 'style', 'text', 'adjust', 'copy', 'copy', 'merge', 'merge'])
    if (kind === 'effect') add({ type: kind, input: input(), effect: pick(['grain', 'vignette', 'bloom']) })
    if (kind === 'style' && styles < 4) {
      styles++
      add({ type: kind, input: input(), style: { id: pick(['ascii', 'mosaic']) } })
    }
    if (kind === 'text') add({ type: kind, input: input(), text: { content: pick(['A', 'B']), size: 0.2 } })
    if (kind === 'adjust') add({ type: kind, input: input(), adjust: { auto: false } })
    if (kind === 'copy' && nodes.length > 1) {
      const node = pick(nodes.slice(1))
      if (node.type !== 'style' && node.type !== 'mask') add(node)
    }
    if (kind === 'merge') {
      const inputs = Array.from({ length: 2 + random(3) }, () => {
        const mask = random(3) ? undefined : add({ type: 'mask', source: pick(['light', 'dark', 'person']), input: pick(pictures) }, false)
        return { from: input(), opacity: pick([1, 0.5]), blend: pick(['normal', 'multiply', 'screen']), ...(mask && { mask }) }
      })
      add({ type: kind, inputs })
    }
  }
  // Several sides at the end: two of the same kind over different steps, and what came last.
  const twins = ['x', 'y'].map(() => add({ type: 'effect', input: 'photo', effect: 'grain' }))
  const [first, second] = twins.map((twin) => add({ type: 'mask', source: 'light', input: twin }, false))
  const left = add({ type: 'merge', inputs: [{ from: 'photo' }, { from: pick(pictures), mask: first }] })
  const right = add({ type: 'merge', inputs: [{ from: 'photo' }, { from: pick(pictures), mask: second }] })
  const output = add({ type: 'merge', inputs: [{ from: left }, { from: right, opacity: 0.5 }, { from: pick(pictures), opacity: 0.5 }] })
  return { version: 3, nodes, output }
}

test('generated graphs of copied and shared nodes, masks and several sides draw the same twice', async ({ page }) => {
  test.setTimeout(180_000)
  const failed = await page.evaluate(
    async (graphs) => {
      const { effects, engine, portrait, compare } = window.studio
      const photo = portrait()
      const failed: string[] = []
      for (const [i, given] of graphs.entries()) {
        try {
          const picture = effects.parseGraph(given)
          const renderer = engine.createRenderer(effects.registry)
          const sides = { owner: 'flow', nodes: given.nodes.map(({ id }) => id) }
          const shown = async () => {
            const bitmap = await renderer.renderBitmap(photo, picture, { size: 240, sides, preview: true })
            const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d', { willReadFrequently: true })!
            context.drawImage(bitmap, 0, 0)
            return context.getImageData(0, 0, bitmap.width, bitmap.height)
          }
          const exported = async () => (await renderer.render(photo, picture, { size: 240 })).image
          for (const draw of [shown, exported]) {
            const { differing } = compare(await draw(), await draw())
            if (differing) failed.push(`graph ${i}: ${differing} pixels differ`)
          }
          renderer.dispose()
        } catch (error) {
          failed.push(`graph ${i}: ${(error as Error).message}`)
        }
      }
      return failed
    },
    Array.from({ length: 24 }, (_, i) => generated(i + 1)),
  )
  expect(failed).toEqual([])
})
