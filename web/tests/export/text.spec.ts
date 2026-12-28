/** Texts in the files that are written: SVG, text and what the binary reports. */
import { expect, test } from '@playwright/test'
import { open } from '../rendering/support'

test.beforeEach(({ page }) => open(page))

const title = { content: 'Příliš žluťoučký "kůň"\n& <pes>', size: 0.11, color: '#FFD84D', outline: { width: 0.06, color: '#C2185B' } }

for (const [name, changes] of [
  ['over the picture', {}],
  ['turned, faded and mixed', { rotation: -20, opacity: 0.7, blend: 'screen' }],
  ['drawn by the style', { into: true, size: 0.2, y: 0.2 }],
] as const) {
  for (const backdrop of ['palette', 'transparent'] as const) {
    test(`the SVG shows a text ${name} as the PNG does, ${backdrop} backdrop`, async ({ page }) => {
      const result = await page.evaluate(
        async ({ text, backdrop }) => {
          const { rasterized } = await import('/tests/export/layers.ts' as string)
          const { effects, engine, output, portrait, recipe, compare, cellColors } = window.studio
          const renderer = engine.createRenderer(effects.registry)
          const photo = portrait()
          const differences: number[] = []
          let svg = ''
          for (const texts of [[], [text]]) {
            const look = recipe('full-block', { params: { columns: 60 }, backdrop, texts })
            const { image } = await renderer.render(photo, look, { size: 600 })
            svg = (await output.toSvg(renderer, photo, look, { size: 600 })).svg
            const drawn = (await rasterized(svg, image.width, image.height)) as ImageData
            differences.push(compare(cellColors(drawn, 120, 150), cellColors(image, 120, 150)).mean)
          }
          renderer.dispose()
          const label = new DOMParser().parseFromString(svg, 'image/svg+xml').querySelector('[aria-label]')
          return { differences, label: label?.getAttribute('aria-label') ?? null }
        },
        { text: { ...title, ...changes }, backdrop },
      )
      const [without, with_] = result.differences
      // As close as without the text, give or take its edges.
      expect(with_!).toBeLessThan(without! + 1.5)
      expect(result.label).toBe('into' in changes ? null : title.content)
    })
  }
}

test('text output holds a text that is in the photo, and leaves one over it out', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { effects, engine, output, portrait, recipe } = window.studio
    const renderer = engine.createRenderer(effects.registry)
    const written = async (into: boolean | undefined) => {
      const texts = into === undefined ? [] : [{ content: 'WWWW', size: 0.25, y: 0.1, into }]
      return output.renderText(renderer, portrait(), recipe('ascii', { params: { columns: 80 }, texts }))
    }
    const [plain, over, into] = [await written(undefined), await written(false), await written(true)]
    renderer.dispose()
    /** Characters that are not blank in the first lines, above the subject. */
    const marks = (text: string) => text.split('\n').slice(0, 8).join('').replace(/ /g, '').length
    return { over: over === plain, added: marks(into) - marks(plain) }
  })
  expect(result.over).toBe(true)
  expect(result.added).toBeGreaterThan(30)
})
