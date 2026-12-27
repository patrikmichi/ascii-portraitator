import { expect, test } from '@playwright/test'
import { open } from '../support'

test.beforeEach(({ page }) => open(page))

test('turning the hue keeps the lightness of every color, also of those it takes out of range', async ({ page }) => {
  const worst = await page.evaluate(async () => {
    const { effects, engine, portrait, recipe } = window.studio
    const renderer = engine.createRenderer(effects.registry)
    const photo = portrait()
    const draw = async (post: object[]) =>
      (await renderer.render(photo, recipe('full-block', { color: { mode: 'photo' }, post }), { size: 600 })).image
    const before = await draw([])
    let worst = 0
    for (const hue of [-90, 90, 180]) {
      const after = await draw([{ id: 'color-filter', params: { hue } }])
      for (let i = 0; i < before.data.length; i += 4) {
        const light = (data: Uint8ClampedArray) => engine.lumaOf(data[i]!, data[i + 1]!, data[i + 2]!) * 255
        worst = Math.max(worst, Math.abs(light(after.data) - light(before.data)))
      }
    }
    return worst
  })
  // Rounding to whole steps of the channels moves lightness by less than this.
  expect(worst).toBeLessThan(2)
})

test('a color taken out of range on both sides is brought back once', async ({ page }) => {
  const { drawn, expected } = await page.evaluate(async () => {
    const { effects, engine, recipe } = window.studio
    const renderer = engine.createRenderer(effects.registry)
    // Magenta turned this far has a channel below black and one above white.
    const image = new ImageData(200, 200)
    for (let i = 0; i < image.data.length; i += 4) image.data.set([255, 0, 255, 255], i)
    const hue = -79
    const middle = async (post: object[]) => {
      const look = recipe('full-block', { color: { mode: 'photo' }, post })
      const { data } = (await renderer.render({ image }, look, { size: 200 })).image
      return [...data.slice((100 * 200 + 100) * 4, (100 * 200 + 100) * 4 + 3)]
    }
    const [r, g, b] = (await middle([])).map((channel) => channel / 255) as [number, number, number]
    const [c, s] = [Math.cos((hue * Math.PI) / 180), Math.sin((hue * Math.PI) / 180)]
    const turned = [
      (0.213 + 0.787 * c - 0.213 * s) * r + (0.715 - 0.715 * c - 0.715 * s) * g + (0.072 - 0.072 * c + 0.928 * s) * b,
      (0.213 - 0.213 * c + 0.143 * s) * r + (0.715 + 0.285 * c + 0.14 * s) * g + (0.072 - 0.072 * c - 0.283 * s) * b,
      (0.213 - 0.213 * c - 0.787 * s) * r + (0.715 - 0.715 * c + 0.715 * s) * g + (0.072 + 0.928 * c + 0.072 * s) * b,
    ]
    const light = engine.lumaOf(r * 255, g * 255, b * 255)
    const moved = turned.map((each) => each + light - engine.lumaOf(turned[0]! * 255, turned[1]! * 255, turned[2]! * 255))
    const fit = Math.min(1, light / (light - Math.min(...moved)), (1 - light) / (Math.max(...moved) - light))
    return {
      drawn: await middle([{ id: 'color-filter', params: { hue } }]),
      expected: moved.map((each) => (light + (each - light) * fit) * 255),
    }
  })
  for (let c = 0; c < 3; c++) expect(Math.abs(drawn[c]! - expected[c]!)).toBeLessThan(2)
})
