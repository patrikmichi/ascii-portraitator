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

test('at no coverage nothing of any style is left, whatever its settings', async ({ page }) => {
  test.slow()
  const left = await page.evaluate(async () => {
    const { effects, engine, portrait, recipe } = window.studio
    const renderer = engine.createRenderer(effects.registry)
    const photo = portrait()
    const left: string[] = []
    for (const { id, params } of effects.registry.styles) {
      // Every setting at its lowest, and at its highest.
      const ends = [0, 1].map((end) =>
        Object.fromEntries(
          params.flatMap<[string, unknown]>((param) => {
            if (param.id === 'columns') return []
            if (param.type === 'number') return [[param.id, end ? param.max : param.min]]
            if (param.type === 'boolean') return [[param.id, end === 1]]
            if (param.type === 'choice') return [[param.id, param.options.at(-end)!.value]]
            return []
          }),
        ),
      )
      for (const [name, settings] of [{}, ...ends].entries()) {
        for (const mode of ['palette', 'photo']) {
          const changes = { params: settings, color: { mode }, backdrop: 'transparent', intensity: { coverage: 0 } }
          const { image } = await renderer.render(photo, recipe(id, changes), { size: 500 })
          if (image.data.some((value, i) => i % 4 === 3 && value > 0)) left.push(`${id} ${name} ${mode}`)
        }
      }
    }
    return left
  })
  expect(left).toEqual([])
})

test('SVG has the marks as brightness, contrast and coverage leave them', async ({ page }) => {
  const [usual, bright, contrasted, covered, none] = await page.evaluate(async () => {
    const { effects, engine, output, portrait, recipe } = window.studio
    const renderer = engine.createRenderer(effects.registry)
    const photo = portrait()
    const marks = []
    for (const intensity of [{}, { brightness: 0.5 }, { contrast: 0.5 }, { coverage: 0.4 }, { coverage: 0 }]) {
      const look = recipe('ascii', { color: { mode: 'photo' }, intensity })
      const { svg } = await output.toSvg(renderer, photo, look, { size: 600 })
      marks.push(svg.match(/<text[^>]*>[^<]*<\/text>/g) ?? [])
    }
    return marks
  })
  expect(bright).not.toEqual(usual)
  expect(contrasted).not.toEqual(usual)
  expect(covered!.length).toBeLessThan(usual!.length * 0.7)
  expect(none).toEqual([])
})
