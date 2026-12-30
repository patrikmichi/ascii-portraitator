import { test } from '@playwright/test'
import { matches, open, save } from '../support'
import { glyphStyles, paletteNames, ported, references, size } from './ported'

for (const palette of paletteNames) {
  test(`the ported styles match their stored references, ${palette}`, async ({ page }) => {
    await open(page)
    for (const id of ported) {
      const drawn = await page.evaluate(
        async ({ id, palette, size }) => {
          const { effects, engine, portrait, recipe, cellColors, png } = window.studio
          const renderer = engine.createRenderer(effects.registry)
          const { label: _, ...colors } = engine.palettes[palette]
          const look = recipe(id, { color: colors })
          const { image, cells } = await renderer.render(portrait(), look, { size })
          renderer.dispose()
          return { cells: await png(cellColors(image, cells.columns, cells.rows)), full: await png(image) }
        },
        { id, palette, size },
      )
      save(`new/${palette}-${id}.png`, drawn.full)
      // The tolerance is on the average over cells. Single cells can be further off, where a tone
      // falls on the other side of a dither, dot or character threshold, so their share is bounded.
      const glyphs = glyphStyles.includes(id)
      const tolerance = glyphs ? 16 : 8
      await matches(
        page,
        references,
        `${palette}-${id}`,
        drawn.cells,
        { mean: tolerance, outliers: { limit: tolerance, share: glyphs ? 0.12 : 0.05 } },
        `new-cells/${palette}-${id}.png`,
      )
    }
  })
}
