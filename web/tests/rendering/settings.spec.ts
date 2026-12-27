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
