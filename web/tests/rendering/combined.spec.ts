/** Settings that were made apart from one another, used together. */
import { expect, test } from '@playwright/test'
import { open } from './support'

test.beforeEach(({ page }) => open(page))

test('turning and straightening an opaque photo leaves it opaque, also in the copy for the screen', async ({ page }) => {
  const made = await page.evaluate(() => {
    const { engine, portrait } = window.studio
    const photo = { ...portrait(), turn: { rotate: 90 as const, flipX: true, straighten: 11 } }
    // Layers treat a photo with alpha of its own differently, which soft edges would ask for.
    // The smaller one first: once the whole photo is turned, that copy serves every size.
    return [200, Infinity].map((longest) => {
      const { image } = engine.turnedPhoto(photo, longest)
      return { clear: engine.hasAlpha(image), width: image.width }
    })
  })
  const [small, whole] = made
  expect([small!.clear, whole!.clear]).toEqual([false, false])
  expect(small!.width).toBeLessThan(whole!.width)
})

test('layers and texts on a turned photo are alike in tiles and in one piece, and in the SVG', async ({ page }) => {
  const results = await page.evaluate(async () => {
    const { rasterized } = await import('/tests/export/layers.ts' as string)
    const { effects, engine, output, portrait, recipe, compare, cellColors } = window.studio
    const renderer = engine.createRenderer(effects.registry)
    const turn = { rotate: 90 as const, flipX: true, straighten: 11 }
    const picture = new ImageData(300, 160)
    for (let i = 0; i < 300 * 160; i++) picture.data.set(i % 300 < 90 ? [200, 40, 40, 255] : [40, 120, 200, 255], i * 4)
    const photo = { ...portrait(), turn, picture, crop: { x: 60, y: 40, width: 520, height: 440 } }
    const results: { tiles: number; svg: number }[] = []
    for (const changes of [
      { backdrop: 'picture', backdropPicture: { fit: 'contain', softness: 0.5 }, backdropOpacity: 0.5 },
      { backdrop: 'transparent' },
    ]) {
      const look = recipe('full-block', {
        params: { columns: 60 },
        color: { mode: 'photo' },
        layers: [{ style: { id: 'full-block', params: { columns: 30 } }, area: 'background' }],
        texts: [
          { content: 'WWWW', size: 0.16, y: 0.15, into: true },
          { content: 'Nine', size: 0.14, y: 0.82, color: '#00FF00' },
        ],
        ...changes,
      })
      const whole = (await renderer.render(photo, look, { size: 600 })).image
      const tiled = (await renderer.render(photo, look, { size: 600, tileSize: 128 })).image
      const { svg } = await output.toSvg(renderer, photo, look, { size: 600 })
      const drawn = (await rasterized(svg, whole.width, whole.height)) as ImageData
      results.push({ tiles: compare(whole, tiled).max, svg: compare(cellColors(drawn, 120, 100), cellColors(whole, 120, 100)).mean })
    }
    renderer.dispose()
    return results
  })
  for (const { tiles, svg } of results) {
    expect(tiles).toBe(0)
    expect(svg).toBeLessThan(4)
  }
})

test('pixel sort and a wave keep a title under them on a turned photo without a backdrop', async ({ page }) => {
  const results = await page.evaluate(async () => {
    const { effects, engine, portrait, recipe, compare } = window.studio
    const renderer = engine.createRenderer(effects.registry)
    const photo = { ...portrait(), turn: { rotate: 90 as const, straighten: 11 } }
    // Above the subject, where only the title's own coverage keeps it from being cut away.
    const title = { content: 'MMM', size: 0.2, y: 0.12, effects: true }
    const results: { tiles: number; ink: number }[] = []
    // Sorting the subject alone draws nothing around it, so the picture is still cut along the mask.
    for (const scope of ['all', 'subject']) {
      const drawn = async (texts: object[], tileSize?: number) => {
        const look = recipe('ascii', { backdrop: 'transparent', texts, post: [{ id: 'pixel-sort', scope }, { id: 'wave' }] })
        return (await renderer.render(photo, look, { size: 600, tileSize })).image
      }
      const [whole, tiled, without] = [await drawn([title]), await drawn([title], 128), await drawn([])]
      let ink = 0
      for (let i = 3; i < whole.data.length; i += 4) ink += Math.max(0, whole.data[i]! - without.data[i]!) / 255
      results.push({ tiles: compare(whole, tiled).max, ink })
    }
    renderer.dispose()
    return results
  })
  for (const { tiles, ink } of results) {
    expect(tiles).toBe(0)
    expect(ink).toBeGreaterThan(3000)
  }
})
