import { expect, test } from '@playwright/test'
import { matches, open, save } from '../support'

test.beforeEach(({ page }) => open(page))

/** Changes to try, and the direction each moves a measure of the cell colors. */
const changes = [
  { id: 'brightness', value: 0.4, measure: 'mean', direction: 1 },
  { id: 'contrast', value: 0.6, measure: 'spread', direction: 1 },
  { id: 'gamma', value: 2, measure: 'mean', direction: 1 },
  { id: 'saturation', value: 0, measure: 'color', direction: -1 },
  { id: 'blur', value: 0.012, measure: 'detail', direction: -1 },
  { id: 'sharpen', value: 1.5, measure: 'detail', direction: 1 },
  { id: 'exposure', value: 1, measure: 'mean', direction: 1 },
  { id: 'highlights', value: -1, measure: 'mean', direction: -1 },
  { id: 'shadows', value: 1, measure: 'mean', direction: 1 },
  { id: 'clarity', value: 1, measure: 'spread', direction: 1 },
] as const

test('each adjustment changes the photo its way, and not at all at its default', async ({ page }) => {
  const result = await page.evaluate(async (changes) => {
    const { effects, engine, portrait, recipe } = window.studio
    const renderer = engine.createRenderer(effects.registry)
    const bare = engine.createRenderer(engine.createRegistry(effects.registry.styles))
    const photo = portrait()
    const look = { params: { columns: 240 }, color: { mode: 'photo' } }

    const measures = ({ colors, coverage, columns }: Awaited<ReturnType<typeof renderer.cells>>) => {
      const values: number[] = []
      let color = 0
      let detail = 0
      const value = (cell: number) => (colors[cell * 3]! + colors[cell * 3 + 1]! + colors[cell * 3 + 2]!) / 3
      for (let i = 0; i < coverage.length; i++) {
        if (coverage[i] !== 255) continue
        const [r, g, b] = [colors[i * 3]!, colors[i * 3 + 1]!, colors[i * 3 + 2]!]
        values.push(value(i))
        color += Math.max(r, g, b) - Math.min(r, g, b)
        if ((i + 1) % columns && coverage[i + 1] === 255) detail += Math.abs(value(i) - value(i + 1))
      }
      const mean = values.reduce((sum, each) => sum + each, 0) / values.length
      const spread = Math.sqrt(values.reduce((sum, each) => sum + (each - mean) ** 2, 0) / values.length)
      return { mean, spread, color: color / values.length, detail: detail / values.length }
    }

    const none = engine.parseRecipe(
      { version: 1, style: { id: 'full-block', params: look.params }, color: look.color },
      engine.createRegistry(effects.registry.styles),
    )
    const untouched = await bare.cells(photo, none)
    const plain = await renderer.cells(photo, recipe('full-block', look))
    const base = measures(plain)
    return {
      unchanged: String(plain.colors) === String(untouched.colors),
      changes: await Promise.all(
        changes.map(async ({ id, value, measure, direction }) => {
          const grid = await renderer.cells(photo, recipe('full-block', { ...look, adjust: { [id]: value } }))
          return { id, moved: ((measures(grid)[measure] - base[measure]) / base[measure]) * direction }
        }),
      ),
    }
  }, changes)
  expect(result.unchanged).toBe(true)
  for (const { id, moved } of result.changes) expect.soft(moved, id).toBeGreaterThan(0.08)
})

for (const { id, value } of changes) {
  test(`${id} has its stored look`, async ({ page }) => {
    const drawn = await page.evaluate(
      async ({ id, value }) => {
        const { effects, engine, portrait, recipe, cellColors, png } = window.studio
        const renderer = engine.createRenderer(effects.registry)
        const look = recipe('full-block', { params: { columns: 200 }, color: { mode: 'photo' }, adjust: { [id]: value } })
        const { image } = await renderer.render(portrait(), look, { size: 750 })
        return { cells: await png(cellColors(image, 100, 125)), full: await png(image) }
      },
      { id, value },
    )
    save(`adjust/${id}.png`, drawn.full)
    await matches(page, new URL('./references/', import.meta.url), `adjust-${id}`, drawn.cells, { mean: 4, outliers: { limit: 16, share: 0.01 } })
  })
}

for (const [style, mode] of [
  ['full-block', 'photo'],
  ['ascii', 'palette'],
]) {
  test(`automatic exposure evens out a stop either way, ${style}`, async ({ page }) => {
    const result = await page.evaluate(
      async ({ style, mode }) => {
        const { effects, engine, portrait, recipe, cellColors, compare, png, row } = window.studio
        const renderer = engine.createRenderer(effects.registry)
        const { image, mask } = portrait()
        const toLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
        const toSrgb = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)
        const exposed = (factor: number) => {
          const data = new Uint8ClampedArray(image.data)
          for (let i = 0; i < data.length; i++) {
            if (i % 4 !== 3) data[i] = toSrgb(Math.min(1, toLinear(data[i]! / 255) * factor)) * 255
          }
          return { image: { ...image, data }, mask }
        }
        const draw = async (factor: number, auto: boolean) => {
          const look = recipe(style!, { color: { mode }, adjust: { auto } })
          const { image, cells } = await renderer.render(exposed(factor), look, { size: 900 })
          return { full: image, cells: cellColors(image, cells.columns, cells.rows) }
        }
        const measure = async (auto: boolean) => {
          const [same, dark, bright] = [await draw(1, auto), await draw(0.5, auto), await draw(2, auto)]
          return {
            images: [dark.full, same.full, bright.full],
            dark: compare(same.cells, dark.cells).mean,
            bright: compare(same.cells, bright.cells).mean,
          }
        }
        const on = await measure(true)
        const off = await measure(false)
        return {
          on: { dark: on.dark, bright: on.bright },
          off: { dark: off.dark, bright: off.bright },
          looks: await png(row([...on.images, ...off.images], 600)),
        }
      },
      { style, mode },
    )
    save(`adjust/auto-${style}.png`, result.looks)
    console.log(`auto ${style}: ${JSON.stringify({ on: result.on, off: result.off })}`)
    expect(result.on.dark).toBeLessThanOrEqual(16)
    expect(result.on.bright).toBeLessThanOrEqual(16)
    // In the photo's own colors the same exposures are far apart without it. Tones in palette
    // colors are stretched to their range either way.
    if (mode === 'photo') expect(result.off.dark).toBeGreaterThan(16)
  })
}

test('noise reduction evens out grain and keeps edges', async ({ page }) => {
  const { grain, edge } = await page.evaluate(async () => {
    const { effects, engine, recipe } = window.studio
    const renderer = engine.createRenderer(effects.registry)
    // Two flat halves with grain of one pixel.
    const image = new ImageData(400, 400)
    for (let i = 0; i < 400 * 400; i++) {
      const tone = (i % 400 < 200 ? 70 : 190) + (((i * 2654435761) >>> 24) % 41) - 20
      image.data.set([tone, tone, tone, 255], i * 4)
    }
    const measure = async (noise: number) => {
      const look = recipe('full-block', { params: { columns: 320 }, color: { mode: 'photo' }, adjust: { noise } })
      const { colors, columns, rows } = await renderer.cells({ image }, look)
      const row = (rows / 2) * columns
      const tones = Array.from({ length: columns }, (_, column) => colors[(row + column) * 3]!)
      const flat = tones.slice(10, columns / 2 - 10)
      const mean = flat.reduce((sum, each) => sum + each, 0) / flat.length
      return {
        grain: flat.reduce((sum, each) => sum + Math.abs(each - mean), 0) / flat.length,
        edge: tones[columns / 2 + 2]! - tones[columns / 2 - 3]!,
      }
    }
    const [before, after] = [await measure(0), await measure(1)]
    return { grain: after.grain / before.grain, edge: after.edge / before.edge }
  })
  expect(grain).toBeLessThan(0.5)
  expect(edge).toBeGreaterThan(0.9)
})

test('exposure makes every portrait clearly lighter or darker in marks, dots and lines', async ({ page }) => {
  const moved = await page.evaluate(async () => {
    const { effects, engine, decode } = window.studio
    const renderer = engine.createRenderer(effects.registry)
    const found: Record<string, number> = {}
    for (const name of ['studio-suit', 'fair', 'dark-on-dark', 'overcast']) {
      const image = await decode(await (await fetch(`/tests/portraits/${name}.jpg`)).blob())
      for (const id of ['ascii', 'dither', 'engraved']) {
        const mean = async (exposure: number) => {
          const look = effects.parseRecipe({ version: 1, style: { id }, color: { background: '#000000', ink: '#FFFFFF' }, adjust: { exposure } })
          const { data } = (await renderer.render({ image }, look, { size: 500 })).image
          let sum = 0
          for (let i = 0; i < data.length; i += 4) sum += data[i]!
          return sum / (data.length / 4)
        }
        const usual = await mean(0)
        found[`${name} ${id} lighter`] = (await mean(1)) / usual - 1
        found[`${name} ${id} darker`] = 1 - (await mean(-1)) / usual
        // Back at its default the picture is what it was.
        found[`${name} ${id} back`] = Math.abs((await mean(0)) - usual)
      }
    }
    return found
  })
  for (const [name, share] of Object.entries(moved)) {
    if (name.endsWith('back')) expect.soft(share, name).toBe(0)
    else expect.soft(share, name).toBeGreaterThan(0.08)
  }
})
