import { expect, test } from '@playwright/test'
import { open, save } from '../rendering/support'

test.beforeEach(({ page }) => open(page))

for (const [name, post] of [
  ['with effects that move it', [{ id: 'glitch' }, { id: 'chromatic-aberration' }]],
  [
    'with a glow and an outline set to nothing',
    [{ id: 'bloom', params: { strength: 0 } }, { id: 'outline', params: { opacity: 0 } }, { id: 'glitch' }],
  ],
] as const) {
  test(`a transparent PNG has no alpha outside the mask, ${name}`, async ({ page }) => {
    const result = await page.evaluate(async (post) => {
      const { effects, engine, output, portrait, recipe, decode, png } = window.studio
      const renderer = engine.createRenderer(effects.registry)
      const photo = portrait()
      const look = recipe('ascii', { post })
      const { blob, width, height } = await output.renderPng(renderer, photo, look, { size: '2k', transparent: true })
      const image = await decode(blob)
      const { mask: subject } = photo
      let outside = 0
      let inside = 0
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          // The mask's pixels around the place in the photo: the soft edge reaches one further.
          const column = Math.floor(((x + 0.5) * subject.width) / width)
          const row = Math.floor(((y + 0.5) * subject.height) / height)
          const around: number[] = []
          for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
              const atX = Math.max(0, Math.min(subject.width - 1, column + dx))
              const atY = Math.max(0, Math.min(subject.height - 1, row + dy))
              around.push(subject.data[atY * subject.width + atX]!)
            }
          }
          const alpha = image.data[(y * width + x) * 4 + 3]!
          if (alpha > 0 && around.every((value) => value === 0)) outside++
          if (alpha > 0 && around.every((value) => value === 255)) inside++
        }
      }
      return { width, height, outside, inside, full: await png(image) }
    }, post)
    save(`export/transparent-${name.replaceAll(' ', '-')}.png`, result.full)
    expect([result.width, result.height]).toEqual([1600, 2000])
    expect(result.outside).toBe(0)
    expect(result.inside).toBeGreaterThan(100_000)
  })
}

test('a transparent PNG keeps the outline and the glow around the subject', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { effects, engine, portrait, recipe, png } = window.studio
    const renderer = engine.createRenderer(effects.registry)
    const photo = portrait()
    const draw = async (post: object[], backdrop = 'transparent') =>
      (await renderer.render(photo, recipe('full-block', { color: { mode: 'photo' }, backdrop, post }), { size: 750 })).image
    /** Pixels outside the mask that are drawn, and drawn far from the subject. */
    const around = (image: ImageData) => {
      let near = 0
      let far = 0
      for (let y = 0; y < image.height; y++) {
        for (let x = 0; x < image.width; x++) {
          const at = y * image.width + x
          if (photo.mask.data[at] || !image.data[at * 4 + 3]) continue
          near++
          // The upper corners are clear of the subject.
          if (y < 60 && (x < 60 || x >= image.width - 60)) far++
        }
      }
      return { near, far }
    }
    const strong = { id: 'bloom', params: { strength: 1, threshold: 0.2, radius: 0.03 } }
    const outline = await draw([{ id: 'outline' }])
    const bloom = await draw([strong])
    const subject = await draw([{ ...strong, scope: 'subject' }])
    return {
      outline: around(outline),
      bloom: around(bloom),
      subject: around(subject),
      looks: [await png(outline), await png(bloom)],
    }
  })
  result.looks.forEach((look, i) => save(`export/transparent-${['outline', 'bloom'][i]}.png`, look))
  expect(result.outline.near).toBeGreaterThan(2000)
  expect(result.outline.far).toBe(0)
  expect(result.bloom.near).toBeGreaterThan(2000)
  expect(result.bloom.far).toBe(0)
  expect(result.subject.near).toBe(0)
})

const svgLooks = [
  { name: 'ascii', style: 'ascii' },
  { name: 'ascii on light', style: 'ascii', changes: { color: { background: '#FFFFFF', ink: '#2C0842', accent: '#9E75BD' } } },
  { name: 'shades', style: 'ascii', changes: { params: { set: 'blocks' } } },
  { name: 'edge-ascii', style: 'edge-ascii' },
  { name: 'half-block', style: 'half-block' },
  { name: 'full-block with gaps', style: 'full-block', changes: { params: { gap: 0.2 } } },
  { name: 'braille', style: 'braille' },
  { name: 'word-fill', style: 'word-fill' },
  { name: 'falling-code', style: 'falling-code' },
  { name: 'typewriter with one strike', style: 'typewriter', changes: { params: { strikes: 1 } } },
  { name: 'transparent', style: 'ascii', changes: { backdrop: 'transparent' } },
  { name: 'original', style: 'ascii', changes: { backdrop: 'original' } },
  { name: 'blurred', style: 'braille', changes: { backdrop: 'blurred' } },
]

test('SVG reads a recipe with params left out as the renderer does', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { effects, engine, output, portrait, recipe } = window.studio
    const renderer = engine.createRenderer(effects.registry)
    const photo = portrait()
    const bare = (id: string) => ({ ...recipe(id), style: { id, params: {} } })
    const typed = await output.toSvg(renderer, photo, bare('typewriter'), { size: 500 }).then(
      () => 'written',
      (error: Error) => error.message,
    )
    const { svg } = await output.toSvg(renderer, photo, bare('falling-code'), { size: 500 })
    return { typed, glows: svg.includes('<filter id="glow"') }
  })
  // The usual typewriter types letters over one another, which has no SVG form.
  expect(result).toEqual({ typed: 'This typewriter look has no SVG form.', glows: true })
})

for (const { name, style, changes } of svgLooks) {
  test(`an SVG opened in Chrome looks like the PNG, ${name}`, async ({ page, context }) => {
    const { svg, columns, rows, width, height, drawn } = await page.evaluate(
      async ({ style, changes }) => {
        const { effects, engine, output, portrait, recipe, png } = window.studio
        const renderer = engine.createRenderer(effects.registry)
        const photo = portrait()
        const look = recipe(style, { post: [{ id: 'grain' }], ...changes })
        const { svg, omitted, notice } = await output.toSvg(renderer, photo, look, { size: 1400 })
        // What the SVG is to look like has no post effects.
        const { image, cells } = await renderer.render(photo, { ...look, post: [] }, { size: 1400 })
        // Both are seen on gray, which shows what is clear.
        const behind = new OffscreenCanvas(image.width, image.height).getContext('2d')!
        behind.fillStyle = '#808080'
        behind.fillRect(0, 0, image.width, image.height)
        behind.drawImage(await createImageBitmap(image), 0, 0)
        if (omitted.join() !== 'grain' || notice !== output.postNotice) throw new Error('the SVG does not say what it lacks')
        return { svg, columns: cells.columns, rows: cells.rows, width: image.width, height: image.height, drawn: await png(behind.getImageData(0, 0, image.width, image.height)) }
      },
      { style, changes },
    )
    const viewer = await context.newPage()
    await viewer.setViewportSize({ width, height })
    await viewer.setContent(`<style>html,body{margin:0;background:#808080}svg{display:block}</style>${svg}`)
    await viewer.evaluate(() => document.fonts.ready)
    const shot = (await viewer.screenshot()).toString('base64')
    await viewer.close()
    const difference = await page.evaluate(
      async ({ shot, drawn, columns, rows }) => {
        const { load, cellColors, compare } = window.studio
        return compare(cellColors(await load(shot), columns, rows), cellColors(await load(drawn), columns, rows), 16)
      },
      { shot, drawn, columns, rows },
    )
    const file = `export/svg-${name.replaceAll(' ', '-')}`
    save(`${file}.png`, shot)
    save(`${file}-drawn.png`, drawn)
    console.log(`svg ${name}: ${JSON.stringify(difference)}`)
    // Every cell is within the tolerance where Chrome draws text as it draws the atlas. On macOS
    // and Windows it gives small text the system's heavier strokes, which no SVG can turn off,
    // so there the tolerance is on the average over cells, with few of them far off. Shades are
    // even tones in the SVG and dots in the atlas, so single cells differ on every system.
    expect(difference.mean).toBeLessThanOrEqual(8)
    expect(difference.beyond).toBeLessThanOrEqual(0.12)
    if (process.platform === 'linux' && name !== 'shades') expect(difference.max).toBeLessThanOrEqual(16)
  })
}

test('the grid is 4096 × 2833 with the styles in the order asked for', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { effects, engine, output, portrait, recipe, compare, png } = window.studio
    const renderer = engine.createRenderer(effects.registry)
    const photo = portrait()
    const look = recipe('dither')
    const order = ['voxel', 'ascii', 'dense', 'halftone', 'led', 'mosaic']
    const grid = await output.renderGrid(renderer, photo, look, order)
    const wrong: string[] = []
    for (const [i, id] of order.entries()) {
      const { image } = await renderer.render(photo, recipe(id), { size: 1280 })
      // Where the image of the style sits in its square of the grid.
      const left = 43 + (i % 3) * 1365 + Math.floor((1280 - image.width) / 2)
      const top = 38 + Math.floor(i / 3) * 1417
      const data = new Uint8ClampedArray(image.width * image.height * 4)
      for (let y = 0; y < image.height; y++) {
        const start = ((top + y) * grid.width + left) * 4
        data.set(grid.data.subarray(start, start + image.width * 4), y * image.width * 4)
      }
      if (compare(image, { width: image.width, height: image.height, data }).max > 1) wrong.push(id)
    }
    const usual = await output.renderGrid(renderer, photo, look)
    return { size: [grid.width, grid.height], wrong, full: await png(engine.resample(usual, 1365, 944)) }
  })
  save('export/grid.png', result.full)
  expect(result.size).toEqual([4096, 2833])
  expect(result.wrong).toEqual([])
})

for (const [size, photoHeight] of [
  ['4k', 750],
  ['original', 2048],
] as const) {
  test(`exports a PNG at ${size === '4k' ? 4096 : 8192}px`, async ({ page }) => {
    test.setTimeout(600_000)
    const result = await page.evaluate(
      async ({ size, photoHeight }) => {
        const { effects, engine, output, portrait, recipe } = window.studio
        const renderer = engine.createRenderer(effects.registry)
        const photo = portrait(Math.round(photoHeight * 0.8), photoHeight)
        // A crop four times the photo is the way to the largest size without the largest photo.
        const crop =
          size === 'original' ? { x: -2000, y: -3072, width: 6554, height: 8192 } : undefined
        const look = recipe('ascii', { backdrop: 'transparent', adjust: { auto: true } })
        const start = performance.now()
        const made = await output.renderPng(renderer, { ...photo, ...(crop && { crop }) }, look, { size })
        const seconds = (performance.now() - start) / 1000
        const header = new DataView(await made.blob.slice(16, 24).arrayBuffer())
        return { seconds, bytes: made.blob.size, size: [header.getUint32(0), header.getUint32(4)] }
      },
      { size, photoHeight },
    )
    console.log(`PNG export ${result.size.join('×')}: ${result.seconds.toFixed(1)}s, ${(result.bytes / 1e6).toFixed(1)} MB`)
    expect(result.size).toEqual(size === '4k' ? [3277, 4096] : [6554, 8192])
  })
}

test('lays the same cells whatever the size a style is drawn at', async ({ page }) => {
  const differing = await page.evaluate(async () => {
    const { effects, engine, portrait, recipe } = window.studio
    const renderer = engine.createRenderer(effects.registry)
    const photo = portrait()
    const found: string[] = []
    for (const { id } of effects.registry.styles) {
      // The sizes of a moving preview, down to its smallest.
      const [full, ...smaller] = await Promise.all(
        [1400, 1050, 700, 525, 350].map(async (size) => (await renderer.render(photo, recipe(id), { size })).cells),
      )
      const grid = (cells: typeof full) => JSON.stringify([cells!.columns, cells!.rows, [...cells!.index], [...cells!.coverage]])
      if (smaller.some((cells) => grid(cells) !== grid(full))) found.push(id)
    }
    return found
  })
  expect(differing).toEqual([])
})

test('draws in the worker a photo too large to copy at once just as the page does', async ({ page }) => {
  const differing = await page.evaluate(async () => {
    const path = '/src/editor/render.ts'
    const { createDrawer } = (await import(/* @vite-ignore */ path)) as typeof import('../../src/editor/render')
    const { engine, effects, recipe } = window.studio
    const image = new ImageData(1800, 1500)
    for (let i = 0; i < image.data.length; i++) image.data[i] = i % 4 === 3 ? 255 : (i >> 6) % 251
    const mask = { width: 1800, height: 1500, data: new Uint8Array(1800 * 1500).map((_, i) => (i % 1800 < 900 ? 255 : 0)) }
    const look = recipe('ascii')
    const drawer = createDrawer('preview')
    const there = await drawer.draw({ image, mask }, look, { size: 900 })
    const here = await engine.createRenderer(effects.registry).render({ image, mask }, look, { size: 900 })
    const canvas = new OffscreenCanvas(here.image.width, here.image.height)
    const context = canvas.getContext('2d')!
    context.drawImage(there as ImageBitmap, 0, 0)
    const drawn = context.getImageData(0, 0, canvas.width, canvas.height).data
    context.clearRect(0, 0, canvas.width, canvas.height)
    context.putImageData(here.image, 0, 0)
    const expected = context.getImageData(0, 0, canvas.width, canvas.height).data
    return drawn.reduce((count, value, i) => count + (Math.abs(value - expected[i]!) > 1 ? 1 : 0), 0)
  })
  expect(differing).toBe(0)
})
