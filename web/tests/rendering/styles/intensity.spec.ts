import { expect, test } from '@playwright/test'
import { open } from '../support'

test.beforeEach(({ page }) => open(page))

test('brightness, contrast and coverage change every style, the same in tiles as in one piece', async ({ page }) => {
  test.slow()
  const failed = await page.evaluate(async () => {
    const { effects, engine, portrait, recipe, compare } = window.studio
    const renderer = engine.createRenderer(effects.registry)
    const photo = portrait()
    const failed: string[] = []
    for (const { id } of effects.registry.styles) {
      for (const mode of ['palette', 'photo']) {
        const draw = async (intensity: object, tileSize?: number) =>
          (await renderer.render(photo, recipe(id, { color: { mode }, intensity }), { size: 600, tileSize })).image
        const usual = await draw({})
        for (const intensity of [{ brightness: -0.5 }, { brightness: 0.5 }, { contrast: -0.5 }, { contrast: 0.5 }, { coverage: 0.4 }]) {
          const changed = await draw(intensity)
          const name = `${id} ${mode} ${JSON.stringify(intensity)}`
          if (compare(usual, changed).differing < usual.width * usual.height * 0.02) failed.push(`${name} changes too little`)
          if (compare(changed, await draw(intensity, 200)).differing) failed.push(`${name} differs in tiles`)
        }
      }
    }
    return failed
  })
  expect(failed).toEqual([])
})
