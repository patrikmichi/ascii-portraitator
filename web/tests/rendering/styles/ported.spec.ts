import { test } from '@playwright/test'
import { matches, open, save } from '../support'
import { glyphStyles, paletteNames, ported, references, size } from './ported'

for (const palette of paletteNames) {
  test(`the ported styles match the old renderer, ${palette}`, async ({ page }) => {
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
      const tolerance = glyphStyles.includes(id) ? 16 : 8
      await matches(
        page,
        references,
        `${palette}-${id}`,
        drawn.cells,
        { mean: tolerance / 4, p99: tolerance, max: tolerance },
        `new-cells/${palette}-${id}.png`,
      )
    }
  })
}
