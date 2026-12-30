import { describe, expect, it } from 'vitest'
import { parseRecipe, registry } from '../../src/effects'
import { createPainter, type Bitmap, type CellContext } from '../../src/engine'

const moving = [...registry.styles, ...registry.post, ...registry.motion].filter((effect) => effect.params.some((param) => param.motion))

describe('moving effects', () => {
  it('are the seven that can move and the two that only move', () => {
    expect(moving.map(({ id }) => id).sort()).toEqual(
      ['crt', 'falling-code', 'glitch', 'grain', 'light-leak', 'reveal', 'shimmer', 'vhs', 'wave'],
    )
  })

  it('stand still unless a rate is set, apart from those that only move', () => {
    for (const effect of moving) {
      const rate = effect.params.find((param) => param.motion)!
      if (effect.kind === 'motion') expect(rate.default, effect.id).toBeGreaterThan(0)
      else expect(rate.default, effect.id).toBe(0)
    }
  })

  it('apply light before the characters leave', () => {
    const recipe = parseRecipe({ version: 1, style: { id: 'ascii' }, motion: { effects: [{ id: 'reveal' }, { id: 'shimmer' }] } })
    expect(recipe.motion!.effects.map(({ id }) => id)).toEqual(['shimmer', 'reveal'])
  })

  it('lets the code fall, and ends each repeat where it began', () => {
    const style = registry.styles.find(({ id }) => id === 'falling-code')!
    const photo: Bitmap = { width: 8, height: 40, data: new Uint8ClampedArray(8 * 40 * 4).fill(255) }
    const context: CellContext = {
      params: parseRecipe({ version: 1, style: { id: 'falling-code' } }).style.params,
      columns: 8,
      rows: 40,
      seed: 1,
      painter: createPainter({ mode: 'palette', background: '#000000', ink: '#FFFFFF' }, []),
      shapes: () => new Float32Array(),
      sample: () => photo,
    }
    const colors = (cycle?: number) => style.cells({ ...context, ...(cycle !== undefined && { cycle }) }).colors
    expect(colors(0)).toEqual(colors())
    expect(colors(0.5)).not.toEqual(colors(0))
    expect(colors(1)).toEqual(colors(0))
  })
})
