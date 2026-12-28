import { expect, test } from '@playwright/test'
import { open } from '../rendering/support'

test.beforeEach(({ page }) => open(page))

for (const [style, backdrop] of [
  ['full-block', 'original'],
  ['full-block', 'blurred'],
  ['ascii', 'original'],
  ['ascii', 'blurred'],
] as const) {
  test(`the SVG of ${style} over the ${backdrop} photo has the layer settings of the PNG`, async ({ page }) => {
    const results = await page.evaluate(
      async ([style, backdrop]) => {
        const { svgDifferences } = await import('/tests/export/layers.ts' as string)
        return svgDifferences(style, backdrop) as Promise<{ variant: string; svg: number; effect: number }[]>
      },
      [style, backdrop] as const,
    )
    const usual = results[0]!.svg
    for (const { variant, svg, effect } of results.slice(1)) {
      console.log(`${style} ${backdrop} ${variant}: ${svg.toFixed(2)} from the PNG, which moved ${effect.toFixed(2)}`)
      // As close as without the setting, give or take what the two text engines add.
      expect.soft(svg, variant).toBeLessThan(usual + 3)
    }
  })
}

test('the SVG masks subject layers once when a layer of the whole photo is under them', async ({ page }) => {
  const masked = await page.evaluate(async () => {
    const { effects, engine, output, portrait, recipe } = window.studio
    const renderer = engine.createRenderer(effects.registry)
    const layers = [{ style: { id: 'ascii' } }, { style: { id: 'ascii' } }]
    const look = recipe('ascii', { area: 'all', backdrop: 'transparent', layers })
    const { svg } = await output.toSvg(renderer, portrait(), look, { size: 300 })
    renderer.dispose()
    return svg.split('mask="url(#subject)"').length - 1
  })
  expect(masked).toBe(1)
})
