import { expect, test } from '@playwright/test'
import type {} from '../fixtures/harness'

test.beforeEach(async ({ page, baseURL }) => {
  await page.goto(baseURL!)
  await page.waitForFunction(() => window.harness !== undefined)
})

for (const mark of ['glyph', 'block']) {
  test(`framing is the same at 1400px and 4096px (${mark})`, async ({ page }) => {
    const result = await page.evaluate(async (mark) => {
      const { engine, registry, recipe, compare, portrait } = window.harness
      const renderer = engine.createRenderer(registry)
      const photo = portrait()
      const look = recipe({ style: { id: 'tone', params: { mark } } })
      const small = await renderer.render(photo, look, { size: 1400 })
      const large = await renderer.render(photo, look, { size: 4096 })
      const scaled = engine.resample(large.image, small.image.width, small.image.height)
      const shifted = await renderer.render({ ...photo, crop: { x: 12, y: 0, width: 600, height: 750 } }, look, {
        size: 1400,
      })
      return {
        sizes: [small.image.width, small.image.height, large.image.width, large.image.height],
        same: compare(small.image, scaled).average,
        moved: compare(shifted.image, scaled).average,
        cells: String(small.cells.index) === String(large.cells.index),
      }
    }, mark)
    expect(result.sizes).toEqual([1120, 1400, 3277, 4096])
    expect(result.cells).toBe(true)
    expect(result.same).toBeLessThanOrEqual(4)
    // The measure does notice a change of framing.
    expect(result.moved).toBeGreaterThan(result.same * 2)
  })
}

const effects = [
  { id: 'spread', scope: 'subject' },
  { id: 'haze' },
  { id: 'grain', scope: 'background' },
]

for (const backdrop of ['original', 'blurred']) {
  test(`tiles are identical to one piece, ${backdrop} backdrop`, async ({ page }) => {
    const result = await page.evaluate(
      async ({ effects, backdrop }) => {
        const { engine, registry, recipe, compare, portrait } = window.harness
        const renderer = engine.createRenderer(registry)
        const photo = portrait()
        const look = recipe({ backdrop, post: effects })
        const whole = await renderer.render(photo, look, { size: 1400, tileSize: 2048 })
        const tiled = await renderer.render(photo, look, { size: 1400, tileSize: 256 })
        const odd = await renderer.render(photo, look, { size: 1400, tileSize: 333 })
        const unspread = await renderer.render(photo, recipe({ backdrop, post: effects.slice(1) }), { size: 1400 })
        return {
          tiled: compare(whole.image, tiled.image).differing,
          odd: compare(whole.image, odd.image).differing,
          spread: compare(whole.image, unspread.image).differing,
        }
      },
      { effects, backdrop },
    )
    expect(result.tiled).toBe(0)
    expect(result.odd).toBe(0)
    expect(result.spread).toBeGreaterThan(10_000)
  })
}

test('tiles are identical to one piece with a style that reads neighbors', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { engine, registry, recipe, compare, portrait } = window.harness
    const renderer = engine.createRenderer(registry)
    const photo = portrait()
    const differing = async (post: object[]) => {
      const look = recipe({ style: { id: 'soft' }, post })
      const whole = await renderer.render(photo, look, { size: 900, tileSize: 1024 })
      const tiled = await renderer.render(photo, look, { size: 900, tileSize: 128 })
      return compare(whole.image, tiled.image).differing
    }
    const soft = await renderer.render(photo, recipe({ style: { id: 'soft' } }), { size: 900 })
    const sharp = await renderer.render(photo, recipe(), { size: 900 })
    return {
      alone: await differing([]),
      // Reaches add up along the chain, from the style into the post effect.
      followed: await differing([{ id: 'spread' }]),
      soft: compare(soft.image, sharp.image).differing,
    }
  })
  expect(result.alone).toBe(0)
  expect(result.followed).toBe(0)
  expect(result.soft).toBeGreaterThan(10_000)
})

test('tiles are identical to one piece when only one axis is cut', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { engine, registry, recipe, compare, portrait } = window.harness
    const renderer = engine.createRenderer(registry)
    const { image } = portrait()
    const look = recipe({ style: { id: 'soft' }, post: [{ id: 'spread' }] })
    const differing = async (width: number, height: number, size: number, tileSize: number) => {
      const photo = { image, crop: { x: 0, y: 150, width, height } }
      const whole = await renderer.render(photo, look, { size, tileSize: size })
      const tiled = await renderer.render(photo, look, { size, tileSize })
      return compare(whole.image, tiled.image).differing
    }
    return {
      wide: await differing(600, 400, 900, 700),
      tall: await differing(400, 600, 900, 700),
      // As long as the largest texture of software WebGL, which leaves no room for a margin.
      longest: await differing(600, 8, 8192, 1024),
    }
  })
  expect(result).toEqual({ wide: 0, tall: 0, longest: 0 })
})

test('a transparent backdrop stays clear outside the mask after post effects', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { engine, registry, recipe, portrait } = window.harness
    const renderer = engine.createRenderer(registry)
    const photo = portrait()
    const draw = async (post: object[]) =>
      (await renderer.render(photo, recipe({ backdrop: 'transparent', post }), { size: 750 })).image
    const plain = await draw([])
    const spread = await draw([{ id: 'spread' }])
    const unchanged = await draw([{ id: 'grain' }])
    let outside = 0
    let edge = 0
    for (let i = 0; i < photo.mask.data.length; i++) {
      if (photo.mask.data[i] === 0 && spread.data[i * 4 + 3]! > 0) outside++
      // An effect that keeps alpha must not thin the soft edge a second time.
      if (plain.data[i * 4 + 3] !== unchanged.data[i * 4 + 3]) edge++
    }
    return { outside, edge }
  })
  expect(result).toEqual({ outside: 0, edge: 0 })
})

test('an adjustment that changes alpha does not affect the next one', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { engine, registry, recipe, portrait } = window.harness
    const renderer = engine.createRenderer(registry)
    // Without the mask every pixel is opaque, so an addition in proportion to alpha is even.
    const photo = { image: portrait().image }
    const colors = async (adjust: object) =>
      String((await renderer.cells(photo, recipe({ color: { mode: 'photo' }, adjust }))).colors)
    // Lift runs first and returns half the alpha; shade adds in proportion to alpha.
    return { shaded: await colors({ shade: 0.2 }), lifted: await colors({ lift: 0.2 }), plain: await colors({}) }
  })
  expect(result.shaded).toBe(result.lifted)
  expect(result.shaded).not.toBe(result.plain)
})

for (const backdrop of ['original', 'blurred']) {
  test(`the ${backdrop} backdrop has no dark edge next to transparency`, async ({ page }) => {
    const darkest = await page.evaluate(async (backdrop) => {
      const { engine, registry, recipe } = window.harness
      const renderer = engine.createRenderer(registry)
      // White on the left, transparent black on the right.
      const data = new Uint8ClampedArray(600 * 600 * 4)
      for (let y = 0; y < 600; y++) data.fill(255, y * 600 * 4, (y * 600 + 301) * 4)
      const look = recipe({ backdrop, color: { background: '#FFFFFF', ink: '#FFFFFF' } })
      const { image } = await renderer.render({ image: { width: 600, height: 600, data } }, look, { size: 450 })
      return image.data.reduce((low, value) => Math.min(low, value), 255)
    }, backdrop)
    expect(darkest).toBeGreaterThanOrEqual(254)
  })
}

test('the reduced copy has no dark edge next to transparency', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { engine, registry, recipe, portrait } = window.harness
    const renderer = engine.createRenderer(registry)
    const look = recipe({
      backdrop: 'transparent',
      color: { background: '#FFFFFF', ink: '#FFFFFF' },
      style: { id: 'tone', params: { mark: 'block' } },
      post: [{ id: 'haze', params: { amount: 1 } }],
    })
    // White ink on a white palette draws every cell white.
    const photo = portrait()
    const { image } = await renderer.render(photo, look, { size: 1400 })
    let edge = 0
    let darkest = 255
    for (let i = 0; i < image.data.length; i += 4) {
      const alpha = image.data[i + 3]!
      if (alpha < 64 || alpha > 192) continue
      edge++
      darkest = Math.min(darkest, image.data[i]!)
    }
    return { edge, darkest }
  })
  expect(result.edge).toBeGreaterThan(100)
  expect(result.darkest).toBeGreaterThanOrEqual(250)
})

test('the whole photo is uploaded only for the original backdrop, and follows the photo', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { engine, registry, recipe, compare, portrait } = window.harness
    const renderer = engine.createRenderer(registry)
    const first = portrait()
    const second = portrait()
    second.image.data.forEach((value, i) => i % 4 !== 3 && (second.image.data[i] = 255 - value))
    const palette = recipe()
    const original = recipe({ backdrop: 'original' })

    const gl = renderer.context
    // Only the photo's own textures are two-dimensional and have mipmaps: its mask and itself.
    let uploads = 0
    let textures = 0
    const mipmaps = gl.generateMipmap.bind(gl)
    gl.generateMipmap = (target) => {
      if (target === gl.TEXTURE_2D) uploads++
      mipmaps(target)
    }
    const create = gl.createTexture.bind(gl)
    gl.createTexture = () => {
      textures++
      return create()
    }
    const remove = gl.deleteTexture.bind(gl)
    gl.deleteTexture = (texture) => {
      textures--
      remove(texture)
    }

    const draw = async (photo: typeof first, look: typeof palette) =>
      (await renderer.render(photo, look, { size: 750 })).image
    /** The same rendering by a renderer that holds nothing yet. */
    const fresh = async (photo: typeof first, look: typeof palette) => {
      const other = engine.createRenderer(registry)
      const { image } = await other.render(photo, look, { size: 750 })
      other.dispose()
      return image
    }
    const differing = async (photo: typeof first, look: typeof palette) =>
      compare(await draw(photo, look), await fresh(photo, look)).differing

    await renderer.cells(first, original)
    const same = [await differing(first, palette)]
    const without = uploads
    same.push(await differing(first, original), await differing(first, palette), await differing(first, original))
    const once = uploads
    const held = textures
    // A new photo while the original backdrop is shown, then back to the palette and again.
    same.push(await differing(second, original))
    const replaced = textures - held
    same.push(await differing(second, palette), await differing(first, palette), await differing(first, original))
    const changed = compare(await draw(first, original), await draw(second, original)).differing

    renderer.context.getExtension('WEBGL_lose_context')!.loseContext()
    same.push(await differing(second, original))
    return { same, without, once, replaced, changed }
  })
  expect(result.same).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0])
  // The mask alone, then the mask and the photo.
  expect(result.without).toBe(1)
  expect(result.once).toBe(2)
  expect(result.replaced).toBe(0)
  expect(result.changed).toBeGreaterThan(10_000)
})

test('scope blends color by its alpha', async ({ page }) => {
  const pixel = await page.evaluate(async () => {
    const { engine, registry, recipe, portrait } = window.harness
    const renderer = engine.createRenderer(registry)
    const photo = portrait()
    // The top rows are half subject; the tones need some of it to be wholly there.
    photo.mask.data.fill(255)
    photo.mask.data.fill(128, 0, photo.mask.width * 100)
    const look = recipe({
      color: { background: '#FFFFFF', ink: '#FFFFFF' },
      post: [{ id: 'clear', scope: 'subject' }],
    })
    const { image } = await renderer.render(photo, look, { size: 300 })
    return [...image.data.slice(0, 4)]
  })
  expect(pixel.slice(0, 3)).toEqual([255, 255, 255])
  expect(pixel[3]).toBeGreaterThanOrEqual(126)
  expect(pixel[3]).toBeLessThanOrEqual(128)
})

test('a 4096px image in 1024px tiles is identical to one piece', async ({ page }) => {
  const differing = await page.evaluate(async (post) => {
    const { engine, registry, recipe, compare, portrait } = window.harness
    const renderer = engine.createRenderer(registry)
    const photo = portrait()
    const look = recipe({ post })
    const tiled = await renderer.render(photo, look, { size: 4096 })
    const whole = await renderer.render(photo, look, { size: 4096, tileSize: 4096 })
    return compare(tiled.image, whole.image).differing
  }, effects)
  expect(differing).toBe(0)
})

test('the same recipe and seed give the same pixels in two runs', async ({ page }) => {
  const run = () =>
    page.evaluate(async (post) => {
      const { engine, registry, recipe, portrait } = window.harness
      const renderer = engine.createRenderer(registry)
      const digest = async (seed: number) => {
        const { image } = await renderer.render(portrait(), recipe({ post, seed, backdrop: 'blurred' }), { size: 900 })
        const hashed = await crypto.subtle.digest('SHA-256', new Uint8Array(image.data))
        return new Uint8Array(hashed).join(',')
      }
      return [await digest(7), await digest(8)]
    }, effects)
  const first = await run()
  await page.reload()
  await page.waitForFunction(() => window.harness !== undefined)
  const second = await run()
  expect(second).toEqual(first)
  expect(first[1]).not.toBe(first[0])
})

test('rendering resumes after the context is lost, between and during renderings', async ({ page }) => {
  const result = await page.evaluate(async (post) => {
    const { engine, registry, recipe, compare, portrait, hooks } = window.harness
    const renderer = engine.createRenderer(registry)
    const photo = portrait()
    const look = recipe({ post })
    const render = () => renderer.render(photo, look, { size: 900, tileSize: 256 })
    const lose = () => renderer.context.getExtension('WEBGL_lose_context')!.loseContext()
    const before = await render()

    const first = renderer.context
    lose()
    const lostBetween = first.isContextLost()
    const between = await render()

    let losses = 0
    const second = renderer.context
    hooks.beforePost = () => {
      // The first call is for the reduced copy, the third for a later tile.
      if (++losses === 3) lose()
    }
    const during = await render()
    const lostDuring = second.isContextLost()

    hooks.beforePost = lose
    const always = await render().then(
      () => 'rendered',
      (error: Error) => error.message,
    )
    delete hooks.beforePost
    const after = await render()
    return {
      lostBetween,
      lostDuring,
      always,
      differing: [between, during, after].map((each) => compare(before.image, each.image).differing),
    }
  }, effects)
  expect(result.lostBetween).toBe(true)
  expect(result.lostDuring).toBe(true)
  expect(result.always).not.toBe('rendered')
  expect(result.differing).toEqual([0, 0, 0])
})

test('a transparent backdrop is clear outside the mask and keeps straight alpha', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { engine, registry, recipe, portrait } = window.harness
    const renderer = engine.createRenderer(registry)
    const photo = portrait()
    const look = recipe({ backdrop: 'transparent', color: { ink: '#F7FAFF', background: '#000000' } })
    const { image } = await renderer.render(photo, look, { size: 750 })
    let outside = 0
    let inside = 0
    let straight = 0
    for (let i = 0; i < photo.mask.data.length; i++) {
      const alpha = image.data[i * 4 + 3]!
      if (photo.mask.data[i] === 0 && alpha > 0) outside++
      if (photo.mask.data[i] === 255 && alpha > 0) inside++
      // Premultiplied color is never brighter than its alpha.
      if (alpha > 0 && image.data[i * 4 + 2]! > alpha + 4) straight++
    }
    return { width: image.width, outside, inside, straight }
  })
  expect(result.width).toBe(600)
  expect(result.outside).toBe(0)
  expect(result.inside).toBeGreaterThan(10_000)
  expect(result.straight).toBeGreaterThan(1000)
})

test('scope limits an effect to the subject or the background', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { engine, registry, recipe, portrait } = window.harness
    const renderer = engine.createRenderer(registry)
    const photo = portrait()
    const draw = async (post: object[]) => (await renderer.render(photo, recipe({ post }), { size: 750 })).image
    const plain = await draw([])
    const changed = async (scope: string) => {
      const image = await draw([{ id: 'grain', scope }])
      const counts = { subject: 0, background: 0 }
      for (let i = 0; i < photo.mask.data.length; i++) {
        if (image.data[i * 4] === plain.data[i * 4]) continue
        if (photo.mask.data[i] === 0) counts.background++
        if (photo.mask.data[i] === 255) counts.subject++
      }
      return counts
    }
    return { subject: await changed('subject'), background: await changed('background') }
  })
  expect(result.subject.background).toBe(0)
  expect(result.subject.subject).toBeGreaterThan(1000)
  expect(result.background.subject).toBe(0)
  expect(result.background.background).toBeGreaterThan(1000)
})

test('photo color modes take colors from the adjusted photo', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { engine, registry, recipe, portrait } = window.harness
    const renderer = engine.createRenderer(registry)
    const photo = portrait()
    const colors = async (changes: object) => {
      const grid = await renderer.cells(photo, recipe({ style: { id: 'tone', params: { mark: 'block' } }, ...changes }))
      const seen = new Set<string>()
      let total = 0
      for (let i = 0; i < grid.coverage.length; i++) {
        if (grid.coverage[i] !== 255) continue
        const color = grid.colors.subarray(i * 3, i * 3 + 3)
        seen.add(color.join(','))
        total += color[0]! + color[1]! + color[2]!
      }
      return { count: seen.size, total }
    }
    return {
      photo: await colors({ color: { mode: 'photo' } }),
      detected: await colors({ color: { mode: 'photo-palette', count: 4 } }),
      lifted: await colors({ color: { mode: 'photo' }, adjust: { lift: 0.2 } }),
    }
  })
  expect(result.photo.count).toBeGreaterThan(100)
  expect(result.detected.count).toBeLessThanOrEqual(4)
  expect(result.lifted.total).toBeGreaterThan(result.photo.total)
})

test('shader and script hashes agree', async ({ page }) => {
  const differences = await page.evaluate(async () => {
    const { engine, registry, recipe, portrait } = window.harness
    const renderer = engine.createRenderer(registry)
    const { image } = await renderer.render(portrait(), recipe({ seed: 4294967295, post: [{ id: 'noise' }] }), {
      size: 300,
    })
    let worst = 0
    for (let y = 0; y < image.height; y++) {
      for (let x = 0; x < image.width; x++) {
        const expected = engine.hash(4294967295, x, y) * 255
        worst = Math.max(worst, Math.abs(image.data[(y * image.width + x) * 4]! - expected))
      }
    }
    return worst
  })
  expect(differences).toBeLessThanOrEqual(1)
})

test('glyphs come from the bundled font, and others are refused', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { engine, registry, recipe, portrait } = window.harness
    const renderer = engine.createRenderer(registry)
    const grid = await renderer.cells(portrait(), recipe({ style: { id: 'tone', params: { characters: ' ░▒▓█' } } }))
    const refused = await renderer
      .cells(portrait(), recipe({ style: { id: 'tone', params: { characters: ' 漢' } } }))
      .then(
        () => '',
        (error: Error) => error.message,
      )
    return {
      glyphs: grid.glyphs.join(''),
      loaded: [...document.fonts].map((face) => `${face.family} ${face.status}`),
      refused,
    }
  })
  expect(result.glyphs).toBe(' ░▒▓█')
  expect(result.loaded.join()).toContain('Portraitator Mono')
  expect(result.refused).toContain('style.params')
})

test('a region of an image is that part of the whole image', async ({ page }) => {
  const differing = await page.evaluate(async () => {
    const { engine, registry, recipe, compare, portrait } = window.harness
    const renderer = engine.createRenderer(registry)
    const photo = portrait()
    const look = recipe({ style: { id: 'soft' }, post: [{ id: 'spread' }] })
    const { image: whole } = await renderer.render(photo, look, { size: 900 })
    const region = { x: 111, y: 77, width: 400, height: 333 }
    const { image: part } = await renderer.render(photo, look, { size: 900, tileSize: 128, region })
    const cut = new ImageData(region.width, region.height)
    for (let y = 0; y < region.height; y++) {
      const from = ((region.y + y) * whole.width + region.x) * 4
      cut.data.set(whole.data.subarray(from, from + region.width * 4), y * region.width * 4)
    }
    return compare(cut, part).differing
  })
  expect(differing).toBe(0)
})

test('fails a drawing for the screen that went wrong in any of its tiles', async ({ page }) => {
  const outcome = await page.evaluate(async () => {
    const { engine, registry, recipe, portrait } = window.harness
    const renderer = engine.createRenderer(registry)
    const draw = WebGL2RenderingContext.prototype.drawArrays
    let draws = 0
    // A call that WebGL refuses, some tiles into the picture.
    WebGL2RenderingContext.prototype.drawArrays = function (...args) {
      if (++draws === 20) this.enable(0)
      draw.apply(this, args)
    }
    const look = recipe({ style: { id: 'soft' } })
    try {
      await renderer.renderBitmap(portrait(), look, { size: 900, tileSize: 128 })
      return `drawn with ${draws} draws`
    } catch (error) {
      return String(error)
    }
  })
  expect(outcome).toContain('WebGL error')
})

test('draws for the screen what it draws for a file, without reading a small copy of it back', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { engine, registry, recipe, portrait, compare } = window.harness
    const renderer = engine.createRenderer(registry)
    const look = recipe({ post: [{ id: 'haze', params: { amount: 0.7 } }] })
    // One photo, whose adjusted frame the second drawing takes over: that reading is for the cells.
    const photo = portrait()
    const { image } = await renderer.render(photo, look, { size: 900, tileSize: 256 })
    const read = WebGL2RenderingContext.prototype.readPixels as (...args: unknown[]) => void
    let reads = 0
    WebGL2RenderingContext.prototype.readPixels = function (this: WebGL2RenderingContext, ...args: unknown[]) {
      reads++
      read.apply(this, args)
    }
    const bitmap = await renderer.renderBitmap(photo, look, { size: 900, tileSize: 256 })
    WebGL2RenderingContext.prototype.readPixels = read as WebGL2RenderingContext['readPixels']
    const drawn = new OffscreenCanvas(image.width, image.height).getContext('2d', { willReadFrequently: true })!
    const written = new OffscreenCanvas(image.width, image.height).getContext('2d', { willReadFrequently: true })!
    drawn.drawImage(bitmap, 0, 0)
    // Through a canvas as well, which rounds colors under alpha its own way.
    written.drawImage(await createImageBitmap(image), 0, 0)
    const differing = compare(written.getImageData(0, 0, image.width, image.height), drawn.getImageData(0, 0, image.width, image.height)).differing
    return { differing, reads }
  })
  expect(result).toEqual({ differing: 0, reads: 0 })
})

test('fails a drawing for the screen that went wrong, however soon after a good one of its shape', async ({ page }) => {
  const outcome = await page.evaluate(async () => {
    const { engine, registry, recipe, portrait } = window.harness
    const renderer = engine.createRenderer(registry)
    const look = recipe({ style: { id: 'soft' } })
    const photo = portrait()
    ;(await renderer.renderBitmap(photo, look, { size: 300 })).close()
    const draw = WebGL2RenderingContext.prototype.drawArrays
    WebGL2RenderingContext.prototype.drawArrays = function (...args) {
      this.enable(0)
      draw.apply(this, args)
    }
    try {
      await renderer.renderBitmap(photo, look, { size: 300 })
      return 'drawn'
    } catch (error) {
      return String(error)
    } finally {
      WebGL2RenderingContext.prototype.drawArrays = draw
    }
  })
  expect(outcome).toContain('WebGL error')
})
