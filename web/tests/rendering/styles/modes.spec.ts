import { expect, test } from '@playwright/test'
import { open } from '../support'
import { ported } from './ported'

test.beforeEach(({ page }) => open(page))

for (const id of ported) {
  test(`${id} renders in every color mode, the same in tiles as in one piece`, async ({ page }) => {
    const result = await page.evaluate(async (id) => {
      const { effects, engine, portrait, recipe, compare } = window.studio
      const renderer = engine.createRenderer(effects.registry)
      const photo = portrait()
      const images: ImageData[] = []
      let tiled = 0
      for (const mode of engine.colorModes) {
        const look = recipe(id, { color: { mode, count: 6 } })
        const whole = await renderer.render(photo, look, { size: 900 })
        const pieces = await renderer.render(photo, look, { size: 900, tileSize: 256 })
        tiled += compare(whole.image, pieces.image).differing
        images.push(whole.image)
      }
      renderer.dispose()
      const [palette, photoColors, detected] = images as [ImageData, ImageData, ImageData]
      const background = engine.rgb('#2C0842')
      let marked = 0
      for (let i = 0; i < palette.data.length; i += 4) {
        if (palette.data[i] !== background[0] || palette.data[i + 2] !== background[2]) marked++
      }
      return {
        tiled,
        marked: marked / (palette.width * palette.height),
        photo: compare(palette, photoColors).mean,
        detected: compare(photoColors, detected).differing,
      }
    }, id)
    expect(result.tiled).toBe(0)
    expect(result.marked).toBeGreaterThan(0.08)
    expect(result.photo).toBeGreaterThan(5)
    expect(result.detected).toBeGreaterThan(1000)
  })
}
