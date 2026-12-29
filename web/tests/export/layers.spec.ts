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

for (const [name, unseen] of [
  ['hidden', { hidden: true }],
  ['at opacity 0', { styleOpacity: 0 }],
] as const) {
  test(`a bottom layer ${name} is not checked for characters its font lacks`, async ({ page }) => {
    const result = await page.evaluate(async (unseen) => {
      const { effects, engine, output, portrait, recipe } = window.studio
      const renderer = engine.createRenderer(effects.registry)
      const photo = portrait()
      const look = recipe('ascii', { params: { custom: ' 漢' }, layers: [{ style: { id: 'ascii' } }], ...unseen })
      const { image } = await renderer.render(photo, look, { size: 300 })
      const { svg } = await output.toSvg(renderer, photo, look, { size: 300 })
      renderer.dispose()
      return { width: image.width, lacking: svg.includes('漢'), texts: svg.includes('<text') }
    }, unseen)
    expect(result.width).toBeGreaterThan(0)
    expect([result.lacking, result.texts]).toEqual([false, true])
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

for (const [backdrop, settings] of [
  ['Look color', { backdrop: 'palette' }],
  ['gradient at half opacity', { backdrop: 'gradient', backdropOpacity: 0.5 }],
] as const) {
  test(`with the ground kept, the next layer replaces a hidden bottom layer over a ${backdrop}`, async ({ page }) => {
    const result = await page.evaluate(async (settings) => {
      const { rasterized } = await import('/tests/export/layers.ts' as string)
      const { effects, engine, output, portrait, recipe, compare } = window.studio
      const renderer = engine.createRenderer(effects.registry)
      const photo = portrait()
      const color = (background: string, ink: string) => ({ background, ink })
      const lower = { style: { id: 'ascii', params: { columns: 40 } }, color: color('#102040', '#FFD84D') }
      const upper = { style: { id: 'braille', params: { columns: 30 } }, color: color('#000000', '#FF6F91') }
      const { style, color: own } = lower
      const before = recipe('ascii', { ...settings, hidden: true, color: color('#23155B', '#FFFFFF'), layers: [lower, upper] })
      const after = recipe('ascii', { ...settings, params: style.params, color: own, ground: '#23155B', layers: [upper] })
      const drawn = []
      for (const look of [before, after]) {
        const { image } = await renderer.render(photo, look, { size: 600 })
        const { svg } = await output.toSvg(renderer, photo, look, { size: 600 })
        drawn.push({ image, svg: (await rasterized(svg, image.width, image.height)) as ImageData })
      }
      renderer.dispose()
      const [a, b] = drawn
      return [compare(a!.image, b!.image).differing, compare(a!.svg, b!.svg).differing]
    }, settings)
    expect(result).toEqual([0, 0])
  })
}

test('the SVG of a layer of the whole photo keeps the alpha of a photo that is transparent itself', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { rasterized } = await import('/tests/export/layers.ts' as string)
    const { effects, engine, output, portrait, recipe, compare, cellColors } = window.studio
    const renderer = engine.createRenderer(effects.registry)
    const given = portrait()
    const data = new Uint8ClampedArray(given.image.data)
    for (let i = 3; i < data.length; i += 4) data[i] = 192
    const photo = { ...given, image: { ...given.image, data } }
    const block = (color: string) => ({
      style: { id: 'full-block', params: { columns: 60 } },
      color: { mode: 'palette', background: color, ink: color },
    })
    const differences: number[] = []
    for (const layers of [[], [block('#0000FF')], [{ ...block('#0000FF'), area: 'background' }]]) {
      const look = recipe('full-block', { params: { columns: 60 }, backdrop: 'transparent', layers })
      const whole = { ...look, ...block('#FF0000'), area: 'all' }
      const { image } = await renderer.render(photo, whole as never, { size: 600 })
      const { svg } = await output.toSvg(renderer, photo, whole as never, { size: 600 })
      const drawn = (await rasterized(svg, image.width, image.height)) as ImageData
      differences.push(compare(cellColors(drawn, 120, 150), cellColors(image, 120, 150)).mean)
    }
    renderer.dispose()
    return differences
  })
  for (const difference of result) expect(difference).toBeLessThan(4)
})
