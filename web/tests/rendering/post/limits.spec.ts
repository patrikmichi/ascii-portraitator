import { expect, test } from '@playwright/test'
import { open, save } from '../support'
import { settings } from './settings'

test.beforeEach(async ({ page }) => open(page))

test('long reaches fit a small texture limit, the same as in one piece', async ({ page }) => {
  const differing = await page.evaluate(async () => {
    const { effects, engine, portrait, recipe, compare } = window.studio
    const photo = portrait()
    const post = [
      { id: 'zoom-blur', params: { amount: 0.12 } },
      { id: 'tilt-blur', params: { amount: 0.035 } },
    ]
    const look = recipe('ascii', { post })
    const roomy = engine.createRenderer(effects.registry)
    const whole = await roomy.render(photo, look, { size: 2048, tileSize: 2048 })
    // A context is made at the first use, and asks for its limit then.
    const limit = WebGL2RenderingContext.prototype.getParameter
    WebGL2RenderingContext.prototype.getParameter = function (name) {
      return name === this.MAX_TEXTURE_SIZE ? 1024 : limit.call(this, name)
    }
    const small = engine.createRenderer(effects.registry)
    const tiled = await small.render(photo, look, { size: 2048 })
    WebGL2RenderingContext.prototype.getParameter = limit
    return compare(whole.image, tiled.image).differing
  })
  expect(differing).toBe(0)
})

test('effects that read far export together, the same as in one piece', async ({ page }) => {
  // The stacks are drawn twice each, without a graphics card on some systems.
  test.setTimeout(240_000)
  const results = await page.evaluate(async () => {
    const { effects, engine, portrait, recipe, compare } = window.studio
    const photo = portrait()
    // Each at its farthest, and so far that together they do not fit around a tile.
    const sort = { id: 'pixel-sort', params: { length: 0.18, lines: 1, direction: 'right' } }
    const glass = { id: 'fluted-glass', params: { amount: 1, width: 0.08 } }
    const liquid = { id: 'liquid', params: { amount: 0.1, swirl: 0.5 } }
    const stacks = [
      [sort, glass, liquid],
      [{ id: 'zoom-blur', params: { amount: 0.12 } }, { ...liquid, scope: 'subject' }, { id: 'wave', params: { amount: 0.04 } }, sort, glass, { id: 'vignette' }],
    ]
    const roomy = engine.createRenderer(effects.registry)
    const wholes = []
    for (const post of stacks) {
      wholes.push((await roomy.render(photo, recipe('ascii', { post }), { size: 2048, tileSize: 2048 })).image)
    }
    // A context is made at the first use, and asks for its limit then.
    const limit = WebGL2RenderingContext.prototype.getParameter
    WebGL2RenderingContext.prototype.getParameter = function (name) {
      return name === this.MAX_TEXTURE_SIZE ? 1024 : limit.call(this, name)
    }
    const small = engine.createRenderer(effects.registry)
    const found: (number | string)[] = []
    for (const [i, post] of stacks.entries()) {
      try {
        const tiled = await small.render(photo, recipe('ascii', { post }), { size: 2048 })
        found.push(compare(wholes[i]!, tiled.image).differing)
        const region = { x: 600, y: 900, width: 300, height: 200 }
        const part = await small.render(photo, recipe('ascii', { post }), { size: 2048, region })
        const same = await roomy.render(photo, recipe('ascii', { post }), { size: 2048, region, tileSize: 2048 })
        found.push(compare(same.image, part.image).differing)
      } catch (error) {
        found.push(String(error))
      }
    }
    WebGL2RenderingContext.prototype.getParameter = limit
    return found
  })
  expect(results).toEqual([0, 0, 0, 0])
})

test('each effect that reads far is the same in tiles at 4096px on a 2048px texture limit', async ({ page }) => {
  // Thirty-two million pixels for each effect, without a graphics card on some systems.
  test.setTimeout(480_000)
  const differing = await page.evaluate(async () => {
    const { effects, engine, portrait, recipe, compare } = window.studio
    const photo = portrait()
    // As far as each of them goes.
    const posts = [
      { id: 'pixel-sort', params: { length: 0.18, lines: 1, direction: 'right' } },
      { id: 'echo', params: { distance: 0.2, copies: 8 } },
      { id: 'liquid', params: { amount: 0.1, swirl: 0.5 } },
      { id: 'fluted-glass', params: { amount: 1, width: 0.08 } },
      { id: 'kaleidoscope', params: { zoom: 0.6 } },
      { id: 'light-streaks', params: { length: 0.35 } },
      { id: 'hologram', params: { amount: 1 } },
      { id: 'heat-map', params: {} },
    ]
    const roomy = engine.createRenderer(effects.registry)
    const found: Record<string, number> = {}
    const wholes = []
    for (const post of posts) {
      wholes.push((await roomy.render(photo, recipe('ascii', { post: [post] }), { size: 4096, tileSize: 4096 })).image)
    }
    // A context is made at the first use, and asks for its limit then.
    const limit = WebGL2RenderingContext.prototype.getParameter
    WebGL2RenderingContext.prototype.getParameter = function (name) {
      return name === this.MAX_TEXTURE_SIZE ? 2048 : limit.call(this, name)
    }
    const small = engine.createRenderer(effects.registry)
    for (const [i, post] of posts.entries()) {
      const tiled = await small.render(photo, recipe('ascii', { post: [post] }), { size: 4096 })
      found[post.id] = compare(wholes[i]!, tiled.image).differing
    }
    WebGL2RenderingContext.prototype.getParameter = limit
    return found
  })
  for (const [id, pixels] of Object.entries(differing)) expect.soft(pixels, id).toBe(0)
})

// Pictures of fifty million pixels, without a graphics card on some systems, so each effect is a test of its own.
test('an effect that reads farther than a texture holds still exports at the largest size', async ({ page }) => {
  test.setTimeout(480_000)
  const result = await page.evaluate(async () => {
    const { effects, engine, portrait, recipe, cellColors, compare } = window.studio
    const photo = portrait()
    // Reads farther at this size than a 2048px texture holds.
    const liquid = recipe('ascii', { post: [{ id: 'liquid', params: { amount: 0.1, swirl: 0.5 } }, { id: 'vignette' }] })
    const roomy = engine.createRenderer(effects.registry)
    const whole = cellColors((await roomy.render(photo, liquid, { size: 8192, tileSize: 8192 })).image, 100, 125)
    // A context is made at the first use, and asks for its limit then.
    const limit = WebGL2RenderingContext.prototype.getParameter
    WebGL2RenderingContext.prototype.getParameter = function (name) {
      return name === this.MAX_TEXTURE_SIZE ? 2048 : limit.call(this, name)
    }
    const small = engine.createRenderer(effects.registry)
    const exported = (await small.render(photo, liquid, { size: 8192 })).image
    const region = { x: 3000, y: 4000, width: 300, height: 200 }
    const part = (await small.render(photo, liquid, { size: 8192, region })).image
    WebGL2RenderingContext.prototype.getParameter = limit
    const same = new ImageData(region.width, region.height)
    for (let y = 0; y < region.height; y++) {
      const at = ((region.y + y) * exported.width + region.x) * 4
      same.data.set(exported.data.subarray(at, at + region.width * 4), y * region.width * 4)
    }
    return {
      size: [exported.width, exported.height],
      liquid: compare(whole, cellColors(exported, 100, 125)).mean,
      region: compare(same, part).differing,
    }
  })
  expect(result.size).toEqual([6554, 8192])
  expect(result.liquid).toBeLessThan(6)
  expect(result.region).toBe(0)
})

test('a sort of pixels that reads farther than a texture holds still exports at the largest size', async ({ page }) => {
  test.setTimeout(480_000)
  const result = await page.evaluate(async () => {
    const { effects, engine, portrait, recipe, cellColors, compare } = window.studio
    const photo = portrait()
    // Reads farther at this size than a 2048px texture holds.
    const sort = recipe('ascii', { post: [{ id: 'pixel-sort', params: { length: 0.18, lines: 1, direction: 'right' } }] })
    const roomy = engine.createRenderer(effects.registry)
    const whole = cellColors((await roomy.render(photo, sort, { size: 8192, tileSize: 8192 })).image, 100, 125)
    // A context is made at the first use, and asks for its limit then.
    const limit = WebGL2RenderingContext.prototype.getParameter
    WebGL2RenderingContext.prototype.getParameter = function (name) {
      return name === this.MAX_TEXTURE_SIZE ? 2048 : limit.call(this, name)
    }
    const small = engine.createRenderer(effects.registry)
    const sorted = (await small.render(photo, sort, { size: 8192 })).image
    WebGL2RenderingContext.prototype.getParameter = limit
    return { size: [sorted.width, sorted.height], sorted: compare(whole, cellColors(sorted, 100, 125)).mean }
  })
  expect(result.size).toEqual([6554, 8192])
  expect(result.sorted).toBeLessThan(6)
})

test('a chain drawn in stages for the screen reads nothing back and is the picture of the file', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { effects, engine, portrait, recipe, compare } = window.studio
    const photo = portrait()
    const post = [
      { id: 'pixel-sort', params: { length: 0.18, lines: 1, direction: 'right' } },
      { id: 'fluted-glass', params: { amount: 1, width: 0.08 } },
      { id: 'liquid', params: { amount: 0.1, swirl: 0.5 } },
    ]
    const look = recipe('ascii', { post })
    const renderer = engine.createRenderer(effects.registry)
    const file = (await renderer.render(photo, look, { size: 2048 })).image
    const read = WebGL2RenderingContext.prototype.readPixels
    let reads = 0
    WebGL2RenderingContext.prototype.readPixels = function (...args: unknown[]) {
      reads++
      return (read as (...all: unknown[]) => void).apply(this, args)
    }
    const bitmap = await renderer.renderBitmap(photo, look, { size: 2048, preview: true })
    WebGL2RenderingContext.prototype.readPixels = read
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')!
    canvas.drawImage(bitmap, 0, 0)
    return { reads, differing: compare(file, canvas.getImageData(0, 0, bitmap.width, bitmap.height)).differing }
  })
  expect(result).toEqual({ reads: 0, differing: 0 })
})

test('all the post effects in small tiles are identical to one piece', async ({ page }) => {
  const differing = await page.evaluate(async (settings) => {
    const { effects, engine, portrait, recipe, compare } = window.studio
    const renderer = engine.createRenderer(effects.registry)
    const photo = portrait()
    const look = recipe('ascii', { post: effects.registry.post.map(({ id }) => ({ id, params: settings[id] ?? {} })) })
    const whole = await renderer.render(photo, look, { size: 1000, tileSize: 2048 })
    const tiled = await renderer.render(photo, look, { size: 1000, tileSize: 256 })
    return compare(whole.image, tiled.image).differing
  }, settings)
  expect(differing).toBe(0)
})

test('the drop shadow lies under the soft edge of a transparent image', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { effects, engine, portrait, recipe, png } = window.studio
    const renderer = engine.createRenderer(effects.registry)
    const photo = portrait()
    const draw = async (post: object[]) => {
      const look = recipe('full-block', { color: { mode: 'photo' }, backdrop: 'transparent', post })
      return (await renderer.render(photo, look, { size: 750 })).image
    }
    const plain = await draw([])
    const shaded = await draw([{ id: 'drop-shadow' }])
    // Under the subject, a black shadow leaves its color times alpha as it was.
    let tinted = 0
    for (let i = 0; i < plain.data.length; i++) {
      if (i % 4 === 3) continue
      const alpha = i - (i % 4) + 3
      if (Math.abs(plain.data[i]! * plain.data[alpha]! - shaded.data[i]! * shaded.data[alpha]!) > 3 * 255) tinted++
    }
    return { tinted, full: await png(shaded) }
  })
  save('post/drop-shadow-under.png', result.full)
  expect(result.tinted).toBe(0)
})

test('the halftone overlay prints no dots of the clear surroundings on a transparent image', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { effects, engine, portrait, recipe, png } = window.studio
    const renderer = engine.createRenderer(effects.registry)
    const photo = portrait()
    photo.image.data.fill(255)
    const look = recipe('full-block', {
      color: { mode: 'photo', background: '#FFFFFF' },
      backdrop: 'transparent',
      post: [{ id: 'halftone-overlay', params: { amount: 1 } }],
    })
    const { image } = await renderer.render(photo, look, { size: 750 })
    // The subject is white, which prints no more than the middle of a dot.
    let dark = 0
    for (let i = 0; i < image.data.length; i += 4) if (image.data[i + 3]! > 8 && image.data[i]! < 150) dark++
    return { dark, full: await png(image) }
  })
  save('post/halftone-overlay-clear.png', result.full)
  expect(result.dark).toBe(0)
})
