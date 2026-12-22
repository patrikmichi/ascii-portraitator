import { expect, test } from '@playwright/test'
import { open, save } from '../support'

test.beforeEach(async ({ page }) => open(page))

test('every style applies the mask once on a transparent backdrop', async ({ page }) => {
  test.fail()
  const alphas = await page.evaluate(async () => {
    const { effects, engine, portrait, recipe } = window.studio
    const renderer = engine.createRenderer(effects.registry)
    const covered = (value: number) => {
      const photo = portrait()
      photo.mask.data.fill(value)
      return photo
    }
    const [full, half] = [covered(255), covered(128)]
    const found: { id: string; full: number; half: number }[] = []
    for (const { id } of effects.registry.styles) {
      const strongest = async (photo: typeof full) => {
        const { image } = await renderer.render(photo, recipe(id, { backdrop: 'transparent' }), { size: 500 })
        return image.data.reduce((most, value, i) => (i % 4 === 3 ? Math.max(most, value) : most), 0)
      }
      found.push({ id, full: await strongest(full), half: await strongest(half) })
    }
    return found
  })
  expect(alphas).toHaveLength(40)
  // Under a half-covering mask the strongest mark is half as opaque, not a quarter.
  const wrong = alphas.filter(({ full, half }) => half > 130 || half < full * 0.43)
  expect(wrong).toEqual([])
})

test('stained glass draws no lead along the edges of the crop', async ({ page }) => {
  test.fail()
  const result = await page.evaluate(async () => {
    const { effects, engine, portrait, recipe, png } = window.studio
    const renderer = engine.createRenderer(effects.registry)
    const photo = portrait()
    photo.mask.data.fill(255)
    photo.image.data.forEach((_, i) => (photo.image.data[i] = i % 4 === 3 ? 255 : 200))
    const look = recipe('stained-glass', { params: { columns: 24, glow: 0 }, color: { mode: 'photo' } })
    const { image } = await renderer.render(photo, look, { size: 720 })
    const { width, height, data } = image
    let lead = 0
    let edge = 0
    let edges = 0
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const dark = data[(y * width + x) * 4]! < 100 ? 1 : 0
        lead += dark
        if (x < 2 || y < 2 || x >= width - 2 || y >= height - 2) {
          edge += dark
          edges++
        }
      }
    }
    return { overall: lead / (width * height), edge: edge / edges, full: await png(image) }
  })
  save('edges/stained-glass.png', result.full)
  console.log(`stained glass lead: ${result.overall.toFixed(3)} overall, ${result.edge.toFixed(3)} at the edges`)
  expect(result.overall).toBeGreaterThan(0.05)
  expect(result.edge).toBeLessThan(result.overall * 1.4)
})
