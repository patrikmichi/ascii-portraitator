import { expect, test } from '@playwright/test'
import { matches, open, save } from '../support'

test.beforeEach(({ page }) => open(page))

const styles = [
  'word-fill',
  'falling-code',
  'typewriter',
  'cmyk-halftone',
  'risograph',
  'woodcut',
  'comic',
  'paper-cut',
  'contour-map',
  'wave-lines',
  'spiral',
  'flow-lines',
  'concentric-rings',
  'low-poly',
  'stained-glass',
  'triangles',
  'circle-packing',
  'toy-bricks',
  'cross-stitch',
  'knit',
  'fuse-beads',
  'oil-paint',
  'pencil-sketch',
]

for (const id of styles) {
  test(`${id} has its stored look, the same in tiles as in one piece`, async ({ page }) => {
    const drawn = await page.evaluate(async (id) => {
      const { effects, engine, portrait, recipe, cellColors, compare, png } = window.studio
      const renderer = engine.createRenderer(effects.registry)
      const photo = portrait()
      const draw = async (size: number, mode = 'palette', tileSize?: number) =>
        (await renderer.render(photo, recipe(id, { color: { mode, count: 6 } }), { size, tileSize })).image
      const whole = await draw(1400)
      const tiled = await draw(1400, 'palette', 256)
      const photoColors = await draw(1400, 'photo')
      const detected = await draw(1400, 'photo-palette')
      const start = performance.now()
      const large = await draw(4096)
      return {
        seconds: (performance.now() - start) / 1000,
        tiled: compare(whole, tiled).differing,
        photo: compare(whole, photoColors).mean,
        detected: compare(photoColors, detected).differing,
        framing: compare(cellColors(whole, 40, 50), cellColors(large, 40, 50)).mean,
        cells: await png(cellColors(whole, 100, 125)),
        full: await png(whole),
        views: [await png(photoColors), await png(detected)],
      }
    }, id)
    console.log(`${id} at 4096px: ${drawn.seconds.toFixed(1)}s`)
    save(`more/${id}.png`, drawn.full)
    save(`more/${id}-photo.png`, drawn.views[0]!)
    save(`more/${id}-detected.png`, drawn.views[1]!)
    expect(drawn.tiled).toBe(0)
    expect(drawn.photo).toBeGreaterThan(5)
    expect(drawn.detected).toBeGreaterThan(1000)
    expect(drawn.framing).toBeLessThan(6)
    await matches(page, new URL('./references/', import.meta.url), id, drawn.cells, { mean: 4, outliers: { limit: 16, share: 0.01 } })
  })
}

test('every style is in one group', async ({ page }) => {
  const { grouped, registered, added } = await page.evaluate((styles) => {
    const { effects } = window.studio
    const registered = effects.registry.styles.map((style) => style.id)
    return {
      grouped: effects.styleGroups.flatMap((group) => group.styles),
      registered,
      added: styles.filter((id) => registered.includes(id)),
    }
  }, styles)
  expect(registered).toHaveLength(40)
  expect(added).toEqual(styles)
  expect([...grouped].sort()).toEqual([...registered].sort())
})
