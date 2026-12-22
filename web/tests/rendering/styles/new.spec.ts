import { expect, test } from '@playwright/test'
import { matches, open, save } from '../support'

test.beforeEach(({ page }) => open(page))

const looks = [
  { name: 'edge-ascii', style: 'edge-ascii' },
  { name: 'led', style: 'led' },
  { name: 'stipple', style: 'stipple' },
  { name: 'engraved', style: 'engraved' },
  { name: 'mosaic', style: 'mosaic' },
  { name: 'dither-blue-noise', style: 'dither', params: { algorithm: 'blue-noise' } },
  { name: 'dither-floyd-steinberg', style: 'dither', params: { algorithm: 'floyd-steinberg' } },
  { name: 'dither-atkinson', style: 'dither', params: { algorithm: 'atkinson' } },
]

for (const { name, style, params } of looks) {
  test(`${name} has its stored look, the same in tiles as in one piece`, async ({ page }) => {
    const drawn = await page.evaluate(
      async ({ style, params }) => {
        const { effects, engine, portrait, recipe, cellColors, compare, png } = window.studio
        const renderer = engine.createRenderer(effects.registry)
        const photo = portrait()
        // Without automatic exposure, which the graphics card computes: error diffusion would
        // carry its last bit of difference between systems across the whole image.
        const look = recipe(style, { params })
        const whole = await renderer.render(photo, look, { size: 1400 })
        const tiled = await renderer.render(photo, look, { size: 1400, tileSize: 256 })
        const views = []
        for (const changes of [
          { color: { background: '#FFFFFF', ink: '#2C0842', accent: '#9E75BD' } },
          { color: { mode: 'photo' } },
        ]) {
          const other = recipe(style, { params, ...changes })
          views.push(await png((await renderer.render(photo, other, { size: 1400 })).image))
        }
        return {
          tiled: compare(whole.image, tiled.image).differing,
          cells: await png(cellColors(whole.image, 100, 125)),
          full: await png(whole.image),
          views,
        }
      },
      { style, params },
    )
    save(`new/${name}.png`, drawn.full)
    save(`new/${name}-light.png`, drawn.views[0]!)
    save(`new/${name}-photo.png`, drawn.views[1]!)
    expect(drawn.tiled).toBe(0)
    await matches(page, new URL('./references/', import.meta.url), name, drawn.cells, { mean: 4, outliers: { limit: 16, share: 0.01 } })
  })
}

for (const [rising, expected] of [
  [true, '/'],
  [false, '\\'],
] as const) {
  test(`Edge ASCII draws ${expected} along a diagonal edge`, async ({ page }) => {
    const result = await page.evaluate(
      async ({ rising, expected }) => {
        const { effects, engine, recipe } = window.studio
        const renderer = engine.createRenderer(effects.registry)
        const [width, height] = [600, 750]
        const data = new Uint8ClampedArray(width * height * 4)
        // Black on one side of the diagonal from corner to corner, white on the other.
        const edgeY = (x: number) => (rising ? height * (1 - x / width) : (height * x) / width)
        for (let y = 0; y < height; y++) {
          for (let x = 0; x < width; x++) {
            const value = y + 0.5 > edgeY(x + 0.5) ? 255 : 0
            data.set([value, value, value, 255], (y * width + x) * 4)
          }
        }
        const look = recipe('edge-ascii', { params: { columns: 96 } })
        const grid = await renderer.cells({ image: { width, height, data } }, look)
        const [cellWidth, cellHeight] = [width / grid.columns, height / grid.rows]
        let crossed = 0
        let matching = 0
        for (let row = 0; row < grid.rows; row++) {
          for (let column = 0; column < grid.columns; column++) {
            // A cell is on the edge when the line runs through the middle half of its width.
            const middle = edgeY((column + 0.5) * cellWidth)
            if (middle < row * cellHeight || middle >= (row + 1) * cellHeight) continue
            crossed++
            if (grid.glyphs[grid.index[row * grid.columns + column]!] === expected) matching++
          }
        }
        return { crossed, share: matching / crossed }
      },
      { rising, expected },
    )
    console.log(`${expected}: ${JSON.stringify(result)}`)
    expect(result.crossed).toBeGreaterThan(50)
    expect(result.share).toBeGreaterThanOrEqual(0.8)
  })
}
