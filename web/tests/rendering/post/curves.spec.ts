import { expect, test } from '@playwright/test'
import { open } from '../support'

test.beforeEach(({ page }) => open(page))

test('the picture is drawn along the curve of the channel and then that of all channels', async ({ page }) => {
  const wrong = await page.evaluate(async () => {
    const { effects, engine, portrait, recipe } = window.studio
    const renderer = engine.createRenderer(effects.registry)
    const photo = portrait()
    const rgb = [[0, 20], [60, 30], [190, 230], [255, 240]] as const
    const red = [[0, 0], [128, 180], [255, 255]] as const
    const draw = async (post: object[]) =>
      (await renderer.render(photo, recipe('full-block', { color: { mode: 'photo' }, post }), { size: 600 })).image
    const before = await draw([])
    const after = await draw([{ id: 'curves', params: { rgb, red } }])
    const all = engine.curveFunction(rgb)
    const own = engine.curveFunction(red)
    let wrong = 0
    for (let i = 0; i < before.data.length; i += 4) {
      const expected = [own(before.data[i]!), before.data[i + 1]!, before.data[i + 2]!].map((v) => Math.round(all(v)))
      if (expected.some((value, c) => after.data[i + c] !== value) || after.data[i + 3] !== before.data[i + 3]) wrong++
    }
    return wrong
  })
  expect(wrong).toBe(0)
})
