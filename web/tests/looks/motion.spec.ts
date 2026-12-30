import { expect, test } from '@playwright/test'
import { open } from './support'

/** Longest edge and frames a second the motions are checked at. */
const size = 320
const rate = 24
/** The smallest rise or fall of the picture's average brightness, of 1, that counts as a change. */
const change = 0.01

test.beforeEach(({ page }) => open(page))

for (const portrait of ['grey-studio', 'dark-on-dark', 'fair']) {
  test(`no motion flashes, and each loops and tiles, on ${portrait}`, async ({ page }) => {
    test.setTimeout(600_000)
    const measured = await page.evaluate(
      async ({ portrait, size, rate, change }) => {
        const { engine, effects, compare } = window.studio
        const { motions, photo } = window.gallery
        const renderer = engine.createRenderer(effects.registry)
        const sitter = await photo(portrait)
        const results = []
        for (const { id, recipe } of motions) {
          const seconds = recipe.motion?.seconds ?? engine.loopSeconds.default
          const frames = seconds * rate
          const draw = async (phase: number, tileSize?: number) =>
            (await renderer.render(sitter, recipe, { size, phase, ...(tileSize && { tileSize }) })).image
          const light: number[] = []
          for (let i = 0; i < frames; i++) {
            const { data } = await draw(i / frames)
            let sum = 0
            for (let at = 0; at < data.length; at += 4) sum += engine.luma([data[at]!, data[at + 1]!, data[at + 2]!])
            light.push(sum / (data.length / 4))
          }
          // Turns from rising to falling and back. The loop is followed twice and counted the second
          // time, so that none at its seam is lost.
          let direction = 0
          let from = light[0]!
          let turns = 0
          for (let i = 0; i < 2 * frames; i++) {
            const now = light[i % frames]!
            const sign = Math.sign(now - from)
            if (direction && sign === direction) from = now
            else if (Math.abs(now - from) >= change) {
              if (i >= frames) turns++
              direction = sign
              from = now
            }
          }
          const first = await draw(0)
          const middle = await draw(0.4)
          results.push({
            id,
            flashes: turns / 2 / seconds,
            changes: compare(first, middle).differing,
            loop: compare(first, await draw(1)).differing,
            tiled: compare(middle, await draw(0.4, 100)).differing,
          })
        }
        return results
      },
      { portrait, size, rate, change },
    )
    console.log(portrait, 'flashes a second', measured.map(({ id, flashes }) => `${id} ${flashes.toFixed(2)}`).join(', '))
    for (const { id, flashes, changes, loop, tiled } of measured) {
      expect(flashes, id).toBeLessThanOrEqual(3)
      expect(changes, id).toBeGreaterThan(100)
      expect(loop, id).toBe(0)
      expect(tiled, id).toBe(0)
    }
  })
}
