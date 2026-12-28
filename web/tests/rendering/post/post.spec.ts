import { expect, test } from '@playwright/test'
import { matches, open, save } from '../support'
import { settings } from './settings'

test.beforeEach(({ page }) => open(page))

/** In the order they apply. */
const effects = [
  'pixelate',
  'posterize',
  'duotone',
  'heat-map',
  'color-filter',
  'levels',
  'curves',
  'pixel-sort',
  'halftone-overlay',
  'drop-shadow',
  'outline',
  'echo',
  'bloom',
  'light-streaks',
  'wave',
  'liquid',
  'fluted-glass',
  'kaleidoscope',
  'lens-distortion',
  'zoom-blur',
  'tilt-blur',
  'glitch',
  'chromatic-aberration',
  'vhs',
  'crt',
  'hologram',
  'light-leak',
  'vignette',
  'grain',
  'dust-scratches',
  'paper-texture',
]

/** Outline, shadow and echo are around the subject by nature, and have no scope. */
const unscoped = ['outline', 'drop-shadow', 'echo']

for (const id of effects) {
  test(`${id} has its stored look, the same in tiles as in one piece`, async ({ page }) => {
    const drawn = await page.evaluate(async ({ id, params }) => {
      const { effects, engine, portrait, recipe, cellColors, compare, png, row } = window.studio
      const renderer = engine.createRenderer(effects.registry)
      const photo = portrait()
      const look = (changes: object) =>
        recipe('full-block', { params: { columns: 150 }, color: { mode: 'photo' }, ...changes })
      const post = [{ id, params }]
      const plain = await renderer.render(photo, look({}), { size: 1000 })
      const whole = await renderer.render(photo, look({ post }), { size: 1000 })
      const tiled = await renderer.render(photo, look({ post }), { size: 1000, tileSize: 256 })
      const ascii = await renderer.render(photo, recipe('ascii', { post }), { size: 1000 })
      return {
        changed: compare(plain.image, whole.image).differing,
        tiled: compare(whole.image, tiled.image).differing,
        cells: await png(cellColors(whole.image, 100, 125)),
        full: await png(row([whole.image, ascii.image], 1000)),
      }
    }, { id, params: settings[id] ?? {} })
    save(`post/${id}.png`, drawn.full)
    expect(drawn.tiled).toBe(0)
    expect(drawn.changed).toBeGreaterThan(1000)
    await matches(page, new URL('./references/', import.meta.url), id, drawn.cells, { mean: 4, outliers: { limit: 16, share: 0.01 } })
  })
}

for (const id of effects.filter((each) => !unscoped.includes(each))) {
  test(`${id} keeps to the subject or the background`, async ({ page }) => {
    const result = await page.evaluate(async ({ id, own }) => {
      const { effects, engine, portrait, recipe } = window.studio
      const renderer = engine.createRenderer(effects.registry)
      const photo = portrait()
      const draw = async (post: object[]) =>
        (await renderer.render(photo, recipe('full-block', { color: { mode: 'photo' }, post }), { size: 750 })).image
      const plain = await draw([])
      // Bloom as strong and wide as it goes, so that light also reaches across the edge.
      const params = id === 'bloom' ? { threshold: 0.2, radius: 0.05, strength: 1 } : own
      const changed = async (scope: string) => {
        const image = await draw([{ id, scope, params }])
        const counts = { subject: 0, background: 0 }
        // The photo and the image have one size, so pixels line up with the mask.
        for (let i = 0; i < photo.mask.data.length; i++) {
          if ([0, 1, 2, 3].every((c) => image.data[i * 4 + c] === plain.data[i * 4 + c])) continue
          if (photo.mask.data[i] === 0) counts.background++
          if (photo.mask.data[i] === 255) counts.subject++
        }
        return counts
      }
      return { width: plain.width, subject: await changed('subject'), background: await changed('background') }
    }, { id, own: settings[id] ?? {} })
    expect(result.width).toBe(600)
    expect(result.subject.background).toBe(0)
    expect(result.subject.subject).toBeGreaterThan(100)
    expect(result.background.subject).toBe(0)
    expect(result.background.background).toBeGreaterThan(100)
  })
}

const added = [
  'pixelate',
  'posterize',
  'duotone',
  'color-filter',
  'levels',
  'curves',
  'halftone-overlay',
  'drop-shadow',
  'wave',
  'lens-distortion',
  'zoom-blur',
  'tilt-blur',
  'vhs',
  'light-leak',
  'dust-scratches',
  'paper-texture',
  'heat-map',
  'pixel-sort',
  'echo',
  'light-streaks',
  'liquid',
  'fluted-glass',
  'kaleidoscope',
  'hologram',
]

/** These have no strength to take away: their defaults are what changes nothing. */
const grades = ['color-filter', 'levels', 'curves']

for (const id of added) {
  test(`${id} leaves the image unchanged at zero strength`, async ({ page }) => {
    const differing = await page.evaluate(async ({ id, grade }) => {
      const { effects, engine, portrait, recipe, compare } = window.studio
      const renderer = engine.createRenderer(effects.registry)
      const photo = portrait()
      const params = grade ? {} : id === 'drop-shadow' ? { opacity: 0 } : { amount: 0 }
      // A transparent image too, whose soft edge and clear pixels a pass could disturb.
      const counts = []
      for (const backdrop of ['palette', 'transparent']) {
        const draw = async (post: object[]) =>
          (await renderer.render(photo, recipe('ascii', { backdrop, post }), { size: 750 })).image
        counts.push(compare(await draw([]), await draw([{ id, params }])).differing)
      }
      return counts
    }, { id, grade: grades.includes(id) })
    expect(differing).toEqual([0, 0])
  })
}

test('a transparent image keeps the drop shadow around the subject', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { effects, engine, portrait, recipe, png } = window.studio
    const renderer = engine.createRenderer(effects.registry)
    const photo = portrait()
    const look = recipe('full-block', { color: { mode: 'photo' }, backdrop: 'transparent', post: [{ id: 'drop-shadow' }] })
    const { image } = await renderer.render(photo, look, { size: 750 })
    let shaded = 0
    for (let at = 0; at < photo.mask.data.length; at++) if (!photo.mask.data[at] && image.data[at * 4 + 3]) shaded++
    return { shaded, full: await png(image) }
  })
  save('post/transparent-drop-shadow.png', result.full)
  expect(result.shaded).toBeGreaterThan(2000)
})

test('all the effects together render at 4096px', async ({ page }) => {
  // Twenty passes over sixteen million pixels, without a graphics card on some systems.
  test.setTimeout(480_000)
  const result = await page.evaluate(async (ids) => {
    const { effects, engine, portrait, recipe, png } = window.studio
    const renderer = engine.createRenderer(effects.registry)
    const look = recipe('ascii', { post: ids.map((id) => ({ id })) })
    const start = performance.now()
    const { image } = await renderer.render(portrait(), look, { size: 4096 })
    const seconds = (performance.now() - start) / 1000
    const order = look.post.map((step) => step.id)
    return { seconds, order, size: [image.width, image.height], full: await png(engine.resample(image, 800, 1000)) }
  }, [...effects].reverse())
  save('post/all.png', result.full)
  console.log(`${result.order.length} post effects at 4096px: ${result.seconds.toFixed(1)}s`)
  expect(result.size).toEqual([3277, 4096])
  // Whatever order a recipe lists them in.
  expect(result.order).toEqual(effects)
})

test('pixel sort draws its streaks in the same places at a preview size and at the largest', async ({ page }) => {
  // Two pictures of fifty million pixels, without a graphics card on some systems.
  test.setTimeout(240_000)
  const { sorted, glass } = await page.evaluate(async () => {
    const { effects, engine, portrait, recipe, cellColors, compare } = window.studio
    const renderer = engine.createRenderer(effects.registry)
    const photo = portrait()
    const apart = async (id: string) => {
      const at = async (size: number) =>
        cellColors((await renderer.render(photo, recipe('ascii', { post: [{ id }] }), { size })).image, 100, 125)
      return compare(await at(1400), await at(8192)).mean
    }
    return { sorted: await apart('pixel-sort'), glass: await apart('fluted-glass') }
  })
  expect(sorted).toBeLessThan(2 * glass)
})
