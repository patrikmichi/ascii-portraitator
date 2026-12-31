import { describe, expect, it } from 'vitest'
import { allParams, createRegistry, parseRecipe, sameValue, withParam, type PostEffect } from '../../src/engine'
import { testEffects } from '../fixtures/effects'

const spot: PostEffect = {
  kind: 'post',
  id: 'spot',
  label: 'Spot',
  params: [
    { id: 'amount', label: 'Amount', type: 'number', default: 1, min: 0, max: 1 },
    { id: 'center', label: 'Position', type: 'point', default: [0.5, 0.5], leftOut: true },
    { id: 'size', label: 'Size', type: 'number', default: 0.2, min: 0, max: 1, leftOut: true },
  ],
  passes: [],
}
const registry = createRegistry([...testEffects, spot])
const parsed = (params: object) =>
  parseRecipe({ version: 1, style: { id: 'tone' }, post: [{ id: 'spot', params }] }, registry).post[0]!.params

describe('a point setting', () => {
  it('is kept as it was given', () => {
    expect(parsed({ center: [0, 1] })).toEqual({ amount: 1, center: [0, 1] })
  })

  it.each([
    ['one number', 0.5, 'center'],
    ['three numbers', [0, 0, 0], 'center'],
    ['an object', { x: 0, y: 0 }, 'center'],
    ['a number past the picture', [0.5, 1.01], 'center[1]'],
    ['text for a number', ['0', 0], 'center[0]'],
  ])('refuses %s', (_, center, field) => {
    expect(() => parsed({ center })).toThrow(expect.objectContaining({ field: `post[0].params.${field}` }))
  })
})

describe('a setting left out at its default', () => {
  it('is not written, whether it was left out or given as the default', () => {
    expect(parsed({})).toEqual({ amount: 1 })
    expect(parsed({ center: [0.5, 0.5], size: 0.2 })).toEqual({ amount: 1 })
  })

  it('has its default among all the settings', () => {
    expect(allParams(spot.params, { amount: 0, size: 0.4 })).toEqual({ amount: 0, center: [0.5, 0.5], size: 0.4 })
  })

  it('leaves the settings when it is set back', () => {
    const moved = withParam(spot.params, { amount: 1 }, 'center', [0.2, 0.3])
    expect(moved).toEqual({ amount: 1, center: [0.2, 0.3] })
    expect(withParam(spot.params, moved, 'center', [0.5, 0.5])).toEqual({ amount: 1 })
    expect(withParam(spot.params, moved, 'amount', 1)).toEqual({ amount: 1, center: [0.2, 0.3] })
  })

  it('compares points by their numbers', () => {
    expect(sameValue([0.5, 0.5], [0.5, 0.5])).toBe(true)
    expect(sameValue([0.5, 0.5], [0.5, 0.4])).toBe(false)
  })
})
