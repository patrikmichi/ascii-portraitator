import { expect, test } from '@playwright/test'
import { open } from '../support'

test.beforeEach(({ page }) => open(page))

const effects = ['bloom', 'vignette', 'zoom-blur', 'lens-distortion', 'kaleidoscope', 'light-leak']

for (const id of effects) {
  test(`${id} without its newer settings draws as before it had them`, async ({ page }) => {
    const differences = await page.evaluate(async (id) => {
      const { againstBefore } = await import('/tests/rendering/post/place.ts' as string)
      return againstBefore(id) as Promise<Record<string, { differing: number; max: number }>>
    }, id)
    expect(Object.keys(differences).length).toBeGreaterThan(4)
    // Not every GPU rounds a place that is a setting as it does a fixed one, so a few pixels may be
    // one step of 255 off.
    for (const [name, { differing, max }] of Object.entries(differences)) {
      expect.soft(max, `${name}, the most a pixel differs`).toBeLessThanOrEqual(1)
      expect.soft(differing, `${name}, pixels that differ`).toBeLessThanOrEqual(25)
    }
  })

  test(`each newer setting of ${id} changes the picture, the same in tiles`, async ({ page }) => {
    const results = await page.evaluate(async (id) => {
      const { newSettings } = await import('/tests/rendering/post/place.ts' as string)
      return newSettings(id) as Promise<{ setting: string; changed: number; tiled: number }[]>
    }, id)
    for (const { setting, changed, tiled } of results) {
      expect.soft(changed, `${setting} changes`).toBeGreaterThan(100)
      expect.soft(tiled, `${setting} in tiles`).toBe(0)
    }
  })

  test(`${id} moved draws alike in preview and export, on layers, merges and moving pictures`, async ({ page }) => {
    const results = await page.evaluate(async (id) => {
      const { moved } = await import('/tests/rendering/post/place.ts' as string)
      return moved(id) as Promise<Record<string, { tiled: number; mean: number }>>
    }, id)
    for (const [name, { tiled, mean }] of Object.entries(results)) {
      console.log(`${id} ${name}: preview against export ${mean.toFixed(2)}`)
      expect.soft(tiled, `${name} in tiles`).toBe(0)
      expect.soft(mean, `${name} preview against export`).toBeLessThan(6)
    }
  })
}

test('an effect works around the place it is given', async ({ page }) => {
  const { bloom, vignette } = await page.evaluate(async () => {
    const { placed } = await import('/tests/rendering/post/place.ts' as string)
    return placed() as Promise<{ bloom: number[]; vignette: number[] }>
  })
  expect(bloom[0]).toBeGreaterThan(5)
  expect(bloom[1]).toBe(0)
  expect(vignette[0]).toBe(0)
  expect(vignette[1]).toBeGreaterThan(30)
})
