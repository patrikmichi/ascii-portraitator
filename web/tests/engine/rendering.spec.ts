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
    let solid = 0
    let partial = 0
    let darkened = 0
    for (let i = 0; i < photo.mask.data.length; i++) {
      const alpha = image.data[i * 4 + 3]!
      if (photo.mask.data[i] === 0 && alpha > 0) outside++
      if (alpha === 255) solid++
      else if (alpha > 0) {
        partial++
        // Premultiplying would darken light ink along its soft edges.
        if (image.data[i * 4 + 2]! < alpha - 4) darkened++
      }
    }
    return { width: image.width, outside, solid, partial, darkened }
  })
  expect(result.width).toBe(600)
  expect(result.outside).toBe(0)
  expect(result.solid).toBeGreaterThan(1000)
  expect(result.partial).toBeGreaterThan(1000)
  expect(result.darkened).toBeLessThan(result.partial / 100)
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
