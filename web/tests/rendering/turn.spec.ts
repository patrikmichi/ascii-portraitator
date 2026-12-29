import { expect, test } from '@playwright/test'
import { open } from './support'

test.beforeEach(({ page }) => open(page))

test('a turned photo draws as the same picture turned beforehand, with its texts, on every backdrop', async ({ page }) => {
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
    // The user's own picture is no part of the photo, and lies as it did however the photo is turned.
    const picture = new ImageData(200, 100)
    for (let i = 0; i < 200 * 100; i++) picture.data.set(i % 200 < 60 ? [255, 0, 0, 255] : [0, 255, 0, 255], i * 4)
    // Letters are set in the finished picture, so turning the photo neither turns nor moves them.
    const texts = [
      { content: 'Fg', size: 0.2, y: 0.15, into: true },
      { content: 'Fg', size: 0.15, y: 0.8 },
    ]
    for (const backdrop of ['palette', 'transparent', 'original', 'blurred', 'picture'] as const) {
      const look = recipe('ascii', { backdrop, texts })
      const turned = await renderer.render({ image, mask, crop, turn: { flipX: true }, picture }, look, { size: 500 })
      const made = await renderer.render({ ...mirrored, crop, picture }, look, { size: 500 })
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

test('a straightened cutout has no color of the ground it was cut from', async ({ page }) => {
  const red = await page.evaluate(async () => {
    const { effects, engine, recipe } = window.studio
    const renderer = engine.createRenderer(effects.registry)
    // A black square kept by the mask, on a red ground.
    const image = new ImageData(400, 400)
    const mask = { width: 400, height: 400, data: new Uint8Array(400 * 400) }
    for (let i = 0; i < 400 * 400; i++) {
      const inside = Math.abs((i % 400) - 199.5) < 90 && Math.abs(Math.floor(i / 400) - 199.5) < 90
      image.data.set([inside ? 0 : 255, 0, 0, 255], i * 4)
      mask.data[i] = inside ? 255 : 0
    }
    const look = recipe('full-block', { params: { columns: 200 }, color: { mode: 'photo' }, backdrop: 'transparent' })
    // The subject is black, so any red in a cell comes from the ground that was cut away.
    const of = async (straighten: number) => {
      const { colors, coverage } = await renderer.cells({ image, mask, turn: { straighten } }, look)
      let most = 0
      for (let cell = 0; cell < coverage.length; cell++) {
        if (coverage[cell]) most = Math.max(most, colors[cell * 3]! - colors[cell * 3 + 1]!)
      }
      return most
    }
    return { plain: await of(0), turned: await of(17) }
  })
  expect(red.turned).toBe(red.plain)
})
