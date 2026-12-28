import { expect, test } from '@playwright/test'
import { open } from './support'

test.beforeEach(({ page }) => open(page))

test('a turned photo draws as the same picture turned beforehand, on every backdrop', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { effects, engine, output, portrait, recipe } = window.studio
    const renderer = engine.createRenderer(effects.registry)
    const { image, mask } = portrait()
    const { width, height } = image
    // Mirrored left to right here, by hand.
    const data = new Uint8ClampedArray(image.data.length)
    const alpha = new Uint8Array(mask.data.length)
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const from = y * width + (width - 1 - x)
        data.set(image.data.subarray(from * 4, from * 4 + 4), (y * width + x) * 4)
        alpha[y * width + x] = mask.data[from]!
      }
    }
    const mirrored = { image: { width, height, data }, mask: { width, height, data: alpha } }
    const crop = { x: 40, y: 60, width: 400, height: 500 }
    const differ: string[] = []
    for (const backdrop of ['palette', 'transparent', 'original', 'blurred'] as const) {
      const look = recipe('ascii', { backdrop })
      const turned = await renderer.render({ image, mask, crop, turn: { flipX: true } }, look, { size: 500 })
      const made = await renderer.render({ ...mirrored, crop }, look, { size: 500 })
      if (String(turned.image.data) !== String(made.image.data)) differ.push(backdrop)
    }
    const quarter = { image, mask, turn: { rotate: 90 as const, straighten: 10 } }
    const svg = await output.toSvg(renderer, quarter, recipe('ascii', {}), { size: 500 })
    const png = output.exportSize('original', quarter)
    return { differ, svg: svg.svg.slice(0, 200), png }
  })
  expect(result.differ).toEqual([])
  expect(result.svg).toContain('width="500" height="400"')
  expect(result.png).toEqual({ width: 750, height: 600 })
})
