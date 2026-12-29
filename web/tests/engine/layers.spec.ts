import { expect, test } from '@playwright/test'
import type {} from '../fixtures/harness'

test.beforeEach(async ({ page, baseURL }) => {
  await page.goto(baseURL!)
  await page.waitForFunction(() => window.harness !== undefined)
})

test('layers that are not drawn leave the pixels as they were', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { engine, registry, recipe, compare, portrait } = window.harness
    const renderer = engine.createRenderer(registry)
    const photo = portrait()
    const { image } = photo
    const differing = async (with_: object, changes: object, given: typeof photo | { image: typeof image }) => {
      const plain = await renderer.render(given, recipe(changes), { size: 700 })
      const layered = await renderer.render(given, recipe({ ...changes, ...with_ }), { size: 700 })
      return compare(plain.image, layered.image).differing
    }
    const soft = { style: { id: 'soft' } }
    const hidden = { layers: [{ ...soft, hidden: true, area: 'background' }] }
    const results: number[] = []
    for (const backdrop of ['palette', 'transparent', 'original']) {
      results.push(await differing(hidden, { backdrop }, photo))
      results.push(await differing({ layers: [{ ...soft, area: 'background' }] }, { backdrop }, { image }))
      // Without a cutout the subject and the whole photo are the same.
      results.push(await differing({ area: 'all' }, { backdrop }, { image }))
    }
    return results
  })
  expect(result).toEqual(Array(9).fill(0))
})

/** Solid cells in one color. */
const solid = (color: string, changes: object = {}) => ({
  style: { id: 'tone', params: { mark: 'block', columns: 64 } },
  color: { background: color, ink: color },
  ...changes,
})

for (const backdrop of ['color', 'transparent']) {
  test(`a subject and a background layer meet without a gap or a doubled edge, ${backdrop} backdrop`, async ({ page }) => {
    const result = await page.evaluate(
      async ({ look, backdrop }) => {
        const { engine, registry, recipe, portrait } = window.harness
        const renderer = engine.createRenderer(registry)
        const photo = portrait()
        const whole = { ...look, backdrop, backdropColor: '#00FF00' }
        const { image } = await renderer.render(photo, recipe(whole), { size: 750 })
        const alone = await renderer.render(photo, recipe({ ...whole, layers: [] }), { size: 750 })
        const mask = engine.resample(
          { width: 600, height: 750, data: new Uint8ClampedArray(Array.from(photo.mask.data).flatMap((m) => [m, m, m, 255])) },
          image.width,
          image.height,
        )
        let gaps = 0
        let mixedAway = 0
        let edge = 0
        for (let i = 0; i < image.data.length; i += 4) {
          const [r, g, b, a] = image.data.subarray(i, i + 4)
          const inside = mask.data[i]!
          // Green or less than full alpha is what is below the two layers.
          if (g! > 1 || a! < 254) gaps++
          // Red is the subject's share and blue the background's, as the mask divides the pixel.
          if (Math.abs(r! - inside) > 2 || Math.abs(b! - (255 - inside)) > 2) mixedAway++
          if (inside > 16 && inside < 240) edge++
        }
        return { gaps, mixedAway, edge, pixels: image.data.length / 4, subjectAlone: alone.image.data.length }
      },
      { look: { ...solid('#FF0000'), layers: [solid('#0000FF', { area: 'background' })] }, backdrop },
    )
    expect(result.edge).toBeGreaterThan(500)
    expect(result.gaps).toBe(0)
    expect(result.mixedAway).toBeLessThan(result.pixels / 500)
  })
}

for (const under of [false, true]) {
  test(`subject layers over one another end at the mask once, ${under ? 'over a whole one' : 'alone'}`, async ({ page }) => {
    const result = await page.evaluate(
      async ({ whole, red, blue }) => {
        const { engine, registry, recipe, portrait } = window.harness
        const renderer = engine.createRenderer(registry)
        const photo = portrait()
        const look = (layers: object[]) => recipe({ ...layers[0], layers: layers.slice(1), backdrop: 'transparent' })
        const base = whole ? [whole] : []
        const both = (await renderer.render(photo, look([...base, red, blue]), { size: 750 })).image
        const upper = (await renderer.render(photo, look([...base, blue]), { size: 750 })).image
        // Blue covers red wholly, so red must make no difference, on the soft edge either.
        let shows = 0
        for (let i = 0; i < both.data.length; i++) if (Math.abs(both.data[i]! - upper.data[i]!) > 2) shows++
        return shows
      },
      { whole: under ? solid('#00FF00', { area: 'all' }) : undefined, red: solid('#FF0000'), blue: solid('#0000FF') },
    )
    expect(result).toBe(0)
  })
}

test('layers at opacity 0 leave the pixels as they were', async ({ page }) => {
  const result = await page.evaluate(
    async ({ look }) => {
      const { engine, registry, recipe, compare, portrait } = window.harness
      const renderer = engine.createRenderer(registry)
      const photo = portrait()
      const unseen = { style: { id: 'soft' }, opacity: 0 }
      const results: number[] = []
      for (const backdrop of ['color', 'transparent']) {
        const plain = await renderer.render(photo, recipe({ ...look, backdrop }), { size: 700 })
        for (const area of ['background', 'all']) {
          const layered = await renderer.render(photo, recipe({ ...look, backdrop, layers: [{ ...unseen, area }] }), { size: 700 })
          results.push(compare(plain.image, layered.image).differing)
        }
      }
      return results
    },
    { look: solid('#FF0000') },
  )
  expect(result).toEqual([0, 0, 0, 0])
})

test('a layer of the whole photo covers the background too, with its opacity and blend mode', async ({ page }) => {
  const result = await page.evaluate(
    async ({ under, over }) => {
      const { engine, registry, recipe, portrait } = window.harness
      const renderer = engine.createRenderer(registry)
      const photo = portrait()
      const corner = async (changes: object) => {
        const { image } = await renderer.render(photo, recipe({ ...under, ...changes }), { size: 750 })
        const at = (x: number, y: number) => Array.from(image.data.subarray((y * image.width + x) * 4, (y * image.width + x) * 4 + 4))
        return { outside: at(5, 5), inside: at(300, 300) }
      }
      return {
        usual: await corner({ layers: [over] }),
        difference: await corner({ layers: [{ ...over, blend: 'difference' }] }),
        half: await corner({ layers: [{ ...over, opacity: 0.5 }] }),
        clear: await corner({ backdrop: 'transparent', layers: [{ ...over, opacity: 0.5 }] }),
      }
    },
    { under: { ...solid('#FF0000'), backdrop: 'color', backdropColor: '#00FF00' }, over: solid('#0000FF', { area: 'all' }) },
  )
  expect(result.usual).toEqual({ outside: [0, 0, 255, 255], inside: [0, 0, 255, 255] })
  // Blue apart from green is both, and from red is both.
  expect(result.difference).toEqual({ outside: [0, 255, 255, 255], inside: [255, 0, 255, 255] })
  // Half of 255 is rounded either way.
  const { inside, outside } = result.half
  for (const half of [outside[1]!, outside[2]!, inside[0]!, inside[2]!]) expect(Math.abs(half - 127.5)).toBeLessThan(1)
  expect(result.clear.outside).toEqual([0, 0, 255, 128])
  expect(result.clear.inside[3]).toBe(255)
})

test('a hidden bottom layer leaves the backdrop and the layers above it', async ({ page }) => {
  const result = await page.evaluate(
    async (look) => {
      const { engine, registry, recipe, compare, portrait } = window.harness
      const renderer = engine.createRenderer(registry)
      const photo = portrait()
      const hidden = await renderer.render(photo, recipe({ ...look, hidden: true }), { size: 750 })
      const clear = await renderer.render(photo, recipe({ ...look, styleOpacity: 0 }), { size: 750 })
      return { differing: compare(hidden.image, clear.image).differing, cells: hidden.cells.columns }
    },
    { ...solid('#FF0000'), layers: [solid('#0000FF', { area: 'background' })] },
  )
  expect(result).toEqual({ differing: 0, cells: 64 })
})

test('hidden layers and, without a cutout, background layers leave the others as they are', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { engine, registry, recipe, compare, portrait } = window.harness
    const renderer = engine.createRenderer(registry)
    const photo = portrait()
    const hidden = { style: { id: 'soft' }, area: 'all', hidden: true }
    const background = { style: { id: 'soft' }, area: 'background' }
    const top = { style: { id: 'tone' }, opacity: 0.5, blend: 'difference' }
    const differing = async (given: typeof photo | { image: typeof photo.image }, all: object[], drawn: object[]) => {
      const four = await renderer.render(given, recipe({ layers: all }), { size: 750 })
      const fewer = await renderer.render(given, recipe({ layers: drawn }), { size: 750 })
      return compare(four.image, fewer.image).differing
    }
    return [
      await differing(photo, [hidden, background, top], [background, top]),
      await differing({ image: photo.image }, [hidden, background, top], [top]),
    ]
  })
  expect(result).toEqual([0, 0])
})

test('the cells of each layer are its own', async ({ page }) => {
  const result = await page.evaluate(
    async (look) => {
      const { engine, registry, recipe, portrait } = window.harness
      const renderer = engine.createRenderer(registry)
      const photo = portrait()
      const covered = async (layer: number) =>
        (await renderer.cells(photo, recipe(look), layer)).coverage.filter((each) => each > 0).length
      const missing = await renderer.cells(photo, recipe(look), 2).then(
        () => '',
        (error: Error) => error.message,
      )
      return { subject: await covered(0), background: await covered(1), missing }
    },
    { ...solid('#FF0000'), layers: [solid('#0000FF', { area: 'all' })] },
  )
  expect(result.background).toBeGreaterThan(result.subject)
  expect(result.missing).toContain('no layer 2')
})

for (const backdrop of ['original', 'blurred', 'transparent']) {
  test(`layers in tiles are identical to one piece, ${backdrop} backdrop`, async ({ page }) => {
    const result = await page.evaluate(async (backdrop) => {
      const { engine, registry, recipe, compare, portrait } = window.harness
      const renderer = engine.createRenderer(registry)
      const photo = portrait()
      const look = recipe({
        backdrop,
        style: { id: 'soft', params: { radius: 0.01 } },
        layers: [
          { style: { id: 'soft', params: { radius: 0.03 } }, area: 'background', opacity: 0.8 },
          { style: { id: 'tone' }, area: 'all', blend: 'screen', opacity: 0.6 },
        ],
        post: [{ id: 'spread', scope: 'subject' }, { id: 'grain', scope: 'background' }],
      })
      const whole = await renderer.render(photo, look, { size: 900, tileSize: 2048 })
      const tiled = await renderer.render(photo, look, { size: 900, tileSize: 256 })
      const odd = await renderer.render(photo, look, { size: 900, tileSize: 133 })
      return [compare(whole.image, tiled.image).differing, compare(whole.image, odd.image).differing]
    }, backdrop)
    expect(result).toEqual([0, 0])
  })
}

test('layers over a photo that is transparent itself end where it does, once', async ({ page }) => {
  const result = await page.evaluate(
    async ({ red, blue }) => {
      const { engine, registry, recipe, compare, portrait } = window.harness
      const renderer = engine.createRenderer(registry)
      const data = new Uint8ClampedArray(portrait().image.data)
      for (let i = 3; i < data.length; i += 4) data[i] = 192
      const photo = { image: { ...portrait().image, data } }
      const look = (bottom: object, ...layers: object[]) => recipe({ ...bottom, layers, backdrop: 'transparent' })
      const upper = (await renderer.render(photo, look(blue), { size: 600 })).image
      const both = (await renderer.render(photo, look(red, blue), { size: 600 })).image
      renderer.dispose()
      return compare(upper, both).differing
    },
    { red: solid('#FF0000'), blue: solid('#0000FF') },
  )
  expect(result).toBe(0)
})

for (const [name, above] of [
  ['alone', []],
  ['under a subject layer', [solid('#0000FF')]],
  ['under a background layer', [solid('#0000FF', { area: 'background' })]],
] as const) {
  test(`a layer of the whole photo keeps the photo's own alpha with a cutout, ${name}`, async ({ page }) => {
    const result = await page.evaluate(
      async ({ whole, above }) => {
        const { engine, registry, recipe, portrait } = window.harness
        const renderer = engine.createRenderer(registry)
        const given = portrait()
        const data = new Uint8ClampedArray(given.image.data)
        for (let i = 3; i < data.length; i += 4) data[i] = 192
        const photo = { ...given, image: { ...given.image, data } }
        const look = recipe({ ...whole, layers: above, backdrop: 'transparent' })
        const { image } = await renderer.render(photo, look, { size: 600 })
        renderer.dispose()
        const alphas = image.data.filter((_, i) => i % 4 === 3)
        return { low: alphas.reduce((a, b) => Math.min(a, b)), high: alphas.reduce((a, b) => Math.max(a, b)) }
      },
      { whole: solid('#FF0000', { area: 'all' }), above: [...above] },
    )
    expect(result.high).toBeLessThanOrEqual(193)
    // A background layer alone leaves the edge between the two to add up.
    expect(result.low).toBeGreaterThanOrEqual(191)
  })
}
