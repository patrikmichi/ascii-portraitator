import { expect, test } from '@playwright/test'
import { styleSettings } from './settings'
import { matches, open } from './support'

test.beforeEach(({ page }) => open(page))

const references = new URL('styles/references/', import.meta.url)
/** Settings whose look is stored, one picture each. */
const stored: Record<string, string> = {
  'voxel outline=1': 'voxel-outline',
  'voxel flipLight=true': 'voxel-light-right',
  'halftone shape=bar': 'halftone-bars',
  'poster-ink outlines=1': 'poster-ink-outlines',
}

for (const style of Object.keys(styleSettings)) {
  test(`each added setting of ${style} changes the picture, the same in tiles`, async ({ page }) => {
    const results = await page.evaluate(async (style) => {
      const { styleChanges } = await import('/tests/rendering/settings.ts' as string)
      const { cellColors, png } = window.studio
      const drawn: { setting: string; changed: number; stepped: number; tiled: number; image: ImageData }[] =
        await styleChanges(style)
      return Promise.all(drawn.map(async ({ image, ...rest }) => ({ ...rest, cells: await png(cellColors(image, 100, 125)) })))
    }, style)
    for (const { setting, changed, stepped, tiled, cells } of results) {
      expect.soft(changed, `${setting} against the default`).toBeGreaterThan(0)
      expect.soft(stepped, `${setting} against the value before`).toBeGreaterThan(0)
      expect.soft(tiled, `${setting} in tiles`).toBe(0)
      const name = stored[`${style} ${setting}`]
      if (name) await matches(page, references, name, cells, { mean: 3 })
    }
  })
}

test('layer settings apply where they should, the same in tiles', async ({ page }) => {
  const { same, changed } = await page.evaluate(async () => {
    const { layerChanges } = await import('/tests/rendering/settings.ts' as string)
    return layerChanges() as Promise<{ same: Record<string, number>; changed: Record<string, number> }>
  })
  for (const [name, differing] of Object.entries(same)) expect.soft(differing, name).toBe(0)
  for (const [name, differing] of Object.entries(changed)) expect.soft(differing, name).toBeGreaterThan(0)
})

test('the shadow of a large stud goes on along its brick', async ({ page }) => {
  const { seams, cut } = await page.evaluate(async () => {
    const { shadowAcrossSeams } = await import('/tests/rendering/settings.ts' as string)
    return shadowAcrossSeams() as Promise<{ seams: number; cut: number }>
  })
  expect(seams).toBeGreaterThan(0)
  expect(cut).toBe(0)
})

test('a change of light brings back what the one before it took past white', async ({ page }) => {
  const reds = await page.evaluate(async () => {
    const { effects, engine, recipe } = window.studio
    const renderer = engine.createRenderer(effects.registry)
    // Two light grays, one half of the photo each.
    const image = new ImageData(400, 400)
    for (let i = 0; i < 400 * 400; i++) {
      const tone = i % 400 < 200 ? 200 : 240
      image.data.set([tone, tone, tone, 255], i * 4)
    }
    const of = async (adjust: Record<string, number | boolean>) => {
      const look = recipe('full-block', { params: { columns: 100 }, color: { mode: 'photo' }, adjust: { auto: false, ...adjust } })
      const { colors, columns, rows } = await renderer.cells({ image }, look)
      return [0.25, 0.75].map((across) => colors[(Math.floor(rows / 2) * columns + Math.floor(columns * across)) * 3]!)
    }
    return { plain: await of({}), raised: await of({ exposure: 1 }), back: await of({ exposure: 1, highlights: -1 }) }
  })
  expect(reds.raised[0]).toBe(reds.raised[1])
  expect(reds.back[1]! - reds.back[0]!).toBeGreaterThan(20)
})
