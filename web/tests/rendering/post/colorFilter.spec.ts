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
