/** Pictures of several layers, compared with stored ones. */
import { test } from '@playwright/test'
import { matches, open } from '../support'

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
    const picture = await page.evaluate(async ({ style, changes }) => {
      const { engine, effects, portrait, recipe, png } = window.studio
      const renderer = engine.createRenderer(effects.registry)
      const { image } = await renderer.render(portrait(), recipe(style, changes), { size: 600 })
      return png(image)
    }, look)
    await matches(page, references, name, picture, { mean: 1.5, outliers: { limit: 16, share: 0.02 } })
  })
}
