import { expect, test } from '@playwright/test'
import { open } from '../support'

test.beforeEach(async ({ page }) => open(page))

test('a turned kaleidoscope repeats all the way around, with no seam', async ({ page }) => {
  const results = await page.evaluate(async () => {
    const { effects, engine, portrait, recipe, compare } = window.studio
    const renderer = engine.createRenderer(effects.registry)
    const photo = portrait()
    const draw = async (segments: number, angle: number) => {
      const post = [{ id: 'kaleidoscope', params: { segments, angle } }]
      return (await renderer.render(photo, recipe('full-block', { color: { mode: 'photo' }, post }), { size: 500 })).image
    }
    // Turned on by one segment, a pattern that repeats around the middle looks as it did.
    const apart: number[] = []
    for (const segments of [3, 5]) {
      apart.push(compare(await draw(segments, 40), await draw(segments, 40 + 360 / segments), 24).beyond)
    }
    return apart
  })
  for (const share of results) expect(share).toBeLessThan(0.005)
})

test('echo draws nothing for the part of the subject the crop cuts away', async ({ page }) => {
  const differing = await page.evaluate(async () => {
    const { effects, engine, portrait, recipe } = window.studio
    const renderer = engine.createRenderer(effects.registry)
    const whole = portrait()
    // The frame starts in the middle of the face, so the left of the subject lies outside it.
    const photo = { ...whole, crop: { x: 300, y: 0, width: 300, height: 750 } }
    const draw = async (post: object[]) =>
      (await renderer.render(photo, recipe('full-block', { color: { mode: 'photo' }, post }), { size: 750 })).image
    const plain = await draw([])
    // One copy, a fifth of the long edge to the right: nothing of the frame lands closer than that to the left edge.
    const echoed = await draw([{ id: 'echo', params: { distance: 0.2, copies: 1, amount: 1 } }])
    let count = 0
    for (let y = 0; y < plain.height; y++) {
      for (let x = 0; x < 145; x++) {
        const i = (y * plain.width + x) * 4
        if ([0, 1, 2, 3].some((c) => plain.data[i + c] !== echoed.data[i + c])) count++
      }
    }
    return count
  })
  expect(differing).toBe(0)
})
