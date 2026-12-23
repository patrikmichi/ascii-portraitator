import { expect, test } from '@playwright/test'
import { open, save } from '../support'

test.beforeEach(async ({ page }) => open(page))

test('every style applies the mask once on a transparent backdrop', async ({ page }) => {
  const alphas = await page.evaluate(async () => {
    const { effects, engine, portrait, recipe } = window.studio
    const renderer = engine.createRenderer(effects.registry)
    // The subject is whole in the upper half and covers two fifths in the lower one.
    const photo = portrait()
    photo.mask.data.fill(255).fill(102, photo.mask.data.length / 2)
    const found: { id: string; full: number; part: number }[] = []
    for (const { id } of effects.registry.styles) {
      const { image } = await renderer.render(photo, recipe(id, { backdrop: 'transparent' }), { size: 500 })
      /** The strongest alpha in the rows between two shares of the height. */
      const strongest = (from: number, to: number) => {
        let most = 0
        for (let y = Math.round(from * image.height); y < Math.round(to * image.height); y++) {
          for (let x = 0; x < image.width; x++) most = Math.max(most, image.data[(y * image.width + x) * 4 + 3]!)
        }
        return most
      }
      found.push({ id, full: strongest(0, 0.45), part: strongest(0.55, 1) })
    }
    return found
  })
  expect(alphas).toHaveLength(40)
  // The strongest mark under it is two fifths as opaque, not that share twice over, nor gone.
  const wrong = alphas.filter(({ full, part }) => part > 104 || part < full * 0.34)
  expect(wrong).toEqual([])
})

test('stained glass draws no lead along the edges of the crop', async ({ page }) => {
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

test('inverting changes every style in the colors of the photo', async ({ page }) => {
  const { shares, view } = await page.evaluate(async () => {
    const { effects, engine, portrait, recipe, compare, png, row } = window.studio
    const renderer = engine.createRenderer(effects.registry)
    const photo = portrait()
    const shares: { id: string; share: number }[] = []
    const inverted: Awaited<ReturnType<typeof renderer.render>>['image'][] = []
    for (const { id } of effects.registry.styles) {
      const draw = async (invert: boolean) =>
        (await renderer.render(photo, recipe(id, { params: { invert }, color: { mode: 'photo' } }), { size: 500 })).image
      inverted.push(await draw(true))
      shares.push({ id, share: compare(await draw(false), inverted.at(-1)!, 16).beyond })
    }
    return { shares, view: await png(row(inverted, 300)) }
  })
  save('edges/inverted.png', view)
  console.log(`inverted: ${shares.map(({ id, share }) => `${id} ${share.toFixed(2)}`).join(', ')}`)
  expect(shares.filter(({ share }) => share < 0.05)).toEqual([])
})
