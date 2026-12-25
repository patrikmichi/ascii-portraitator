import { describe, expect, it } from 'vitest'
import { parseRecipe, registry } from '../../src/effects'
import { rgb } from '../../src/engine'
import { looks, shuffle } from '../../src/looks'

const unique = (values: readonly string[]) => new Set(values).size === values.length

/** The 100 looks and seeds the browser tests draw as well. */
const shuffles = Array.from({ length: 100 }, (_, seed) => ({ look: looks[seed % looks.length]!, seed }))

describe('looks', () => {
  it('are 30 to 40, each with its own id and name', () => {
    expect(looks.length).toBeGreaterThanOrEqual(30)
    expect(looks.length).toBeLessThanOrEqual(40)
    expect(unique(looks.map(({ id }) => id))).toBe(true)
    expect(unique(looks.map(({ name }) => name))).toBe(true)
  })

  it('are valid recipes as they stand', () => {
    for (const { id, recipe } of looks) expect(parseRecipe(recipe), id).toEqual(recipe)
  })

  it('use every style except those that lose the face or read like another', () => {
    const used = new Set(looks.map(({ recipe }) => recipe.style.id))
    expect(registry.styles.map(({ id }) => id).filter((id) => !used.has(id)).sort()).toEqual([
      'circle-packing',
      'cross-stitch',
      'crosshatch',
      'edge-ascii',
      'falling-code',
      'knit',
      'mosaic',
      'paper-cut',
      'typewriter',
      'voxel',
      'wave-lines',
      'word-fill',
    ])
  })
})

describe('Shuffle', () => {
  it('gives the same recipe for the same look and seed, and others for other seeds', () => {
    for (const { look, seed } of shuffles) expect(shuffle(look, seed, true)).toEqual(shuffle(look, seed, true))
    for (const look of looks) {
      const results = Array.from({ length: 8 }, (_, seed) => JSON.stringify(shuffle(look, seed, true)))
      expect(new Set(results).size, look.id).toBe(8)
    }
  })

  it('changes only the palette, the density and one effect, and stays valid', () => {
    for (const { look, seed } of shuffles) {
      const { recipe } = look
      const result = shuffle(look, seed, true)
      const name = `${look.id} with seed ${seed}`
      expect(parseRecipe(result), name).toEqual(result)

      // The photo color modes keep their colors, and only the ground behind them changes.
      const { background, ink, accent, ...rest } = result.color
      const { background: from, ink: fromInk, accent: fromAccent, ...kept } = recipe.color
      expect(background, name).not.toBe(from)
      expect(rest, name).toEqual(kept)
      if (recipe.color.mode !== 'palette') expect([ink, accent], name).toEqual([fromInk, fromAccent])

      const { columns, ...params } = result.style.params
      const { columns: before, ...others } = recipe.style.params
      expect([result.style.id, params], name).toEqual([recipe.style.id, others])
      expect(columns, name).not.toBe(before)
      expect((columns as number) / (before as number), name).toBeGreaterThan(0.88)
      expect((columns as number) / (before as number), name).toBeLessThan(1.17)

      const changed = result.post.filter(
        (step) => JSON.stringify(step) !== JSON.stringify(recipe.post.find(({ id }) => id === step.id)),
      )
      expect(changed.length, name).toBe(1)
      for (const step of recipe.post) expect(result.post.map(({ id }) => id), name).toContain(step.id)

      const { color: _c, style: _s, post: _p, ...same } = result
      const { color: _rc, style: _rs, post: _rp, ...original } = recipe
      expect(same, name).toEqual(original)
    }
  })

  it('keeps an outline apart from the background', () => {
    for (const look of looks.filter(({ recipe }) => recipe.post.some(({ id }) => id === 'outline'))) {
      for (let seed = 0; seed < 100; seed++) {
        const { color, post } = shuffle(look, seed, true)
        const outline = rgb(post.find(({ id }) => id === 'outline')!.params.color as string)
        const distance = Math.hypot(...rgb(color.background).map((value, i) => value - outline[i]!))
        expect(distance, `${look.id} with seed ${seed}`).toBeGreaterThan(100)
      }
    }
  })

  it('adds an effect to the whole photo when there is no cutout', () => {
    for (const look of looks) {
      const before = new Set(look.recipe.post.map((step) => JSON.stringify(step)))
      for (let seed = 0; seed < 100; seed++) {
        const changed = shuffle(look, seed, false).post.filter((step) => !before.has(JSON.stringify(step)))
        expect(changed.map(({ scope }) => scope), `${look.id} with seed ${seed}`).toEqual(['all'])
      }
    }
  })

  it('recolors a photo backdrop, which hides the background color', () => {
    const covered = looks.filter(({ recipe }) => ['original', 'blurred'].includes(recipe.backdrop))
    expect(covered.length).toBeGreaterThan(0)
    for (const look of covered) {
      const before = look.recipe.post.find(({ id }) => id === 'duotone')?.params
      for (let seed = 0; seed < 100; seed++) {
        const duotone = shuffle(look, seed, true).post.find(({ id }) => id === 'duotone')
        expect(duotone?.scope, `${look.id} with seed ${seed}`).toBe('background')
        expect(duotone?.params, `${look.id} with seed ${seed}`).not.toEqual(before)
      }
    }
  })
})
