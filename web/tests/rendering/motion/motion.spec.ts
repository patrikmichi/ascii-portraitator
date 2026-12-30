import { expect, test } from '@playwright/test'
import { matches, open, save } from '../support'

test.beforeEach(({ page }) => open(page))

interface Case {
  id: string
  kind: 'post' | 'style' | 'motion'
  rate: number
  /** The share of cells that may differ clearly from the stored frame, 0.01 unless given. */
  share?: number
}

const cases: Case[] = [
  { id: 'glitch', kind: 'post', rate: 4 },
  { id: 'grain', kind: 'post', rate: 4 },
  { id: 'wave', kind: 'post', rate: 1 / 3 },
  { id: 'vhs', kind: 'post', rate: 4 },
  { id: 'crt', kind: 'post', rate: 1 / 3 },
  { id: 'light-leak', kind: 'post', rate: 1 / 3 },
  { id: 'falling-code', kind: 'style', rate: 1 / 3 },
  // Its light makes the soft edges of the characters bolder, and with them how each system smooths a font.
  { id: 'shimmer', kind: 'motion', rate: 1 / 3, share: 0.03 },
  { id: 'reveal', kind: 'motion', rate: 1 / 3 },
]

/** The points of the loop the stored frames are at. */
const phases = [0.2, 0.45, 0.8]

for (const each of cases) {
  test(`${each.id} moves in a loop, each frame the same however it is reached`, async ({ page }) => {
    const drawn = await page.evaluate(
      async ({ each: { id, kind, rate }, phases }) => {
        const { effects, engine, portrait, recipe, cellColors, compare, png, row } = window.studio
        const renderer = engine.createRenderer(effects.registry)
        const photo = portrait()
        const look = (at: number) => {
          if (kind === 'style') return recipe(id, { params: { columns: 60, rate: at } })
          const changes = kind === 'post' ? { post: [{ id, params: { rate: at } }] } : { motion: { effects: [{ id, params: { rate: at } }] } }
          return recipe('ascii', { params: { columns: 100 }, ...changes })
        }
        const draw = async (rate: number, phase?: number, tileSize?: number) =>
          (await renderer.render(photo, look(rate), { size: 600, ...(phase !== undefined && { phase }), ...(tileSize && { tileSize }) })).image
        const still = await draw(0)
        // A motion effect at rest must leave the picture of the recipe that does not have it.
        const without =
          kind === 'motion' ? (await renderer.render(photo, recipe('ascii', { params: { columns: 100 } }), { size: 600 })).image : still
        // Out of order, then in order: a frame owes nothing to the one before it.
        const late = await draw(rate, phases[2])
        const frames = []
        for (const phase of phases) frames.push(await draw(rate, phase))
        const first = await draw(rate, 0)
        const atRest = await Promise.all([draw(rate), draw(0, phases[1])])
        const small = { width: 100, height: 125 }
        return {
          order: compare(late, frames[2]!).differing,
          loop: compare(first, await draw(rate, 1)).differing,
          tiled: compare(frames[1]!, await draw(rate, phases[1], 170)).differing,
          rest: [still, ...atRest].map((image) => compare(without, image).differing),
          changes: [compare(frames[0]!, frames[1]!).differing, compare(frames[1]!, frames[2]!).differing],
          cells: await Promise.all(frames.map((frame) => png(cellColors(frame, small.width, small.height)))),
          full: await png(row(frames, 750)),
        }
      },
      { each, phases },
    )
    save(`motion/${each.id}.png`, drawn.full)
    expect(drawn.order).toBe(0)
    expect(drawn.loop).toBe(0)
    expect(drawn.tiled).toBe(0)
    expect(drawn.rest).toEqual([0, 0, 0])
    for (const changed of drawn.changes) expect(changed).toBeGreaterThan(200)
    for (const [i, cells] of drawn.cells.entries()) {
      await matches(page, new URL('./references/', import.meta.url), `${each.id}-${i + 1}`, cells, {
        mean: 4,
        outliers: { limit: 16, share: each.share ?? 0.01 },
      })
    }
  })
}

test('motion effects move every layer, before the backdrop is added', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { effects, engine, portrait, recipe, compare } = window.studio
    const renderer = engine.createRenderer(effects.registry)
    const photo = portrait()
    const changes = {
      color: { background: '#101020', ink: '#E0E0E0' },
      layers: [{ style: { id: 'halftone', params: { columns: 40 } }, area: 'background', color: { ink: '#4080FF' } }],
    }
    const moved = recipe('ascii', { ...changes, motion: { effects: [{ id: 'reveal', params: { rate: 0.33, hold: 0 } }] } })
    const draw = async (of: typeof moved, phase: number) => (await renderer.render(photo, of, { size: 600, phase })).image
    const empty = await draw(moved, 0)
    const ground = recipe('ascii', { ...changes, styleOpacity: 0, layers: [] })
    const full = await draw(recipe('ascii', changes), 0)
    return {
      // With no character there yet, both layers leave the backdrop alone.
      empty: compare(empty, await draw(ground, 0)).differing,
      full: compare(empty, full).differing,
    }
  })
  expect(result.empty).toBe(0)
  expect(result.full).toBeGreaterThan(1000)
})

test('a frame for the screen is the one read back, also with a text laid over it', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { effects, engine, portrait, recipe, compare } = window.studio
    const renderer = engine.createRenderer(effects.registry)
    const photo = portrait()
    const moving = { post: [{ id: 'glitch', params: { rate: 4 } }], motion: { effects: [{ id: 'shimmer' }] } }
    const found: number[] = []
    for (const look of [recipe('ascii', moving), recipe('ascii', { ...moving, texts: [{ content: 'Hello', y: 0.8 }] })]) {
      for (const phase of [0.25, 0.6]) {
        const read = (await renderer.render(photo, look, { size: 600, phase })).image
        const bitmap = await renderer.renderBitmap(photo, look, { size: 600, phase })
        const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d', { willReadFrequently: true })!
        context.drawImage(bitmap, 0, 0)
        found.push(compare(read, context.getImageData(0, 0, bitmap.width, bitmap.height)).max)
        bitmap.close()
      }
    }
    return found
  })
  for (const max of result) expect(max).toBeLessThanOrEqual(1)
})
