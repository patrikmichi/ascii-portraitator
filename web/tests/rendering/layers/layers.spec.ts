/** Pictures of several layers, compared with stored ones. */
import { expect, test } from '@playwright/test'
import { matches, open, save } from '../support'

test.beforeEach(({ page }) => open(page))

const references = new URL('references/', import.meta.url)

const pictures = {
  'subject-and-background': {
    style: 'ascii',
    changes: {
      params: { columns: 90 },
      layers: [{ style: { id: 'halftone' }, area: 'background', color: { background: '#2C0842', ink: '#8F6FC2' } }],
    },
  },
  blended: {
    style: 'halftone',
    changes: {
      area: 'all',
      layers: [
        { style: { id: 'ascii', params: { columns: 90 } }, color: { ink: '#FFC857' }, blend: 'screen', opacity: 0.85 },
      ],
    },
  },
}

for (const [name, look] of Object.entries(pictures)) {
  test(`draws the ${name} pair as stored`, async ({ page }) => {
    const drawn = await page.evaluate(async ({ style, changes }) => {
      const { engine, effects, portrait, recipe, cellColors, png } = window.studio
      const renderer = engine.createRenderer(effects.registry)
      const { image, cells } = await renderer.render(portrait(), recipe(style, changes), { size: 600 })
      return { cells: await png(cellColors(image, cells.columns, cells.rows)), full: await png(image) }
    }, look)
    save(`new/${name}.png`, drawn.full)
    // Averages over the cells are compared: macOS rasterizes glyphs a little heavier.
    await matches(page, references, name, drawn.cells, { mean: 4, outliers: { limit: 16, share: 0.01 } }, `new-cells/${name}.png`)
  })
}

test('exports four layers at 4096px, the same in tiles as at once', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { engine, effects, portrait, recipe, compare } = window.studio
    const renderer = engine.createRenderer(effects.registry)
    const look = recipe('ascii', {
      layers: [
        { style: { id: 'halftone' }, area: 'background' },
        { style: { id: 'dither' }, area: 'all', blend: 'screen', opacity: 0.6 },
        { style: { id: 'braille' }, blend: 'multiply' },
      ],
    })
    const started = performance.now()
    const tiled = await renderer.render(portrait(), look, { size: 4096 })
    const milliseconds = Math.round(performance.now() - started)
    const whole = await renderer.render(portrait(), look, { size: 4096, tileSize: 4096 })
    return { differing: compare(tiled.image, whole.image).differing, height: tiled.image.height, milliseconds }
  })
  console.log(`four layers at 4096px: ${result.milliseconds} ms`)
  expect(result.height).toBe(4096)
  expect(result.differing).toBe(0)
})

test('a background layer changes nothing of any subject style away from the edge', async ({ page }) => {
  const changed = await page.evaluate(async () => {
    const { engine, effects, portrait, recipe } = window.studio
    const renderer = engine.createRenderer(effects.registry)
    const photo = portrait()
    const background = { style: { id: 'full-block' }, area: 'background' }
    const render = async (style: string, changes: object) =>
      (await renderer.render(photo, recipe(style, { backdrop: 'color', ...changes }), { size: 600 })).image
    /** The pixels of an image whose surroundings, out to `reach` pixels, the mask holds entirely. */
    const inside = ({ width, height }: { width: number; height: number }, reach: number) => {
      const { data } = photo.mask
      const full = (x: number, y: number) => data[Math.round((y * 749) / (height - 1)) * 600 + Math.round((x * 599) / (width - 1))] === 255
      const found: number[] = []
      for (let y = reach; y < height - reach; y += 2) {
        for (let x = reach; x < width - reach; x += 2) {
          if ([-reach, 0, reach].every((dy) => [-reach, 0, reach].every((dx) => full(x + dx, y + dy)))) found.push((y * width + x) * 4)
        }
      }
      return found
    }
    const changed: Record<string, number> = {}
    for (const { id } of effects.registry.styles) {
      const alone = await render(id, {})
      const met = await render(id, { layers: [background] })
      const deep = inside(alone, 40)
      const differing = deep.filter((at) => [0, 1, 2].some((c) => Math.abs(alone.data[at + c]! - met.data[at + c]!) > 2))
      if (!deep.length || differing.length > deep.length / 500) changed[id] = differing.length / deep.length
    }
    return changed
  })
  expect(changed).toEqual({})
})
