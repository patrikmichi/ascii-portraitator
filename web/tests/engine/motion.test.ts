import { describe, expect, it } from 'vitest'
import { createRegistry, parseRecipe, RecipeError, type MotionEffect, type StyleEffect } from '../../src/engine'
import { still, timeOf } from '../../src/engine/motion'

const style: StyleEffect = {
  kind: 'style',
  id: 'plain',
  label: 'Plain',
  params: [],
  passes: [],
  grid: () => ({ columns: 1, rows: 1 }),
  cells: () => {
    throw new Error('not drawn')
  },
}
const blink: MotionEffect = {
  kind: 'motion',
  id: 'blink',
  label: 'Blink',
  params: [{ id: 'rate', label: 'Rate', type: 'number', default: 1, min: 0, max: 24, motion: true }],
  passes: [],
}
const sway: MotionEffect = { ...blink, id: 'sway' }
const registry = createRegistry([style, blink, sway])

const recipe = (motion?: unknown) =>
  parseRecipe({ version: 1, style: { id: 'plain' }, ...(motion !== undefined && { motion }) }, registry)

const refused = (motion: unknown) => {
  try {
    recipe(motion)
  } catch (error) {
    return (error as RecipeError).field
  }
}

describe('the time of a moving effect', () => {
  const at = (rate: number, phase: number | undefined, seconds = 3) => timeOf(blink.params, { rate }, phase, seconds)

  it('stands still without a phase, at a rate of 0 and for an effect without a rate', () => {
    expect(at(2, undefined)).toBe(still)
    expect(at(0, 0.5)).toBe(still)
    expect(timeOf([], {}, 0.5, 3)).toBe(still)
  })

  it('makes a rate the nearest whole number of repeats a loop, at least one', () => {
    const steps = (rate: number) => new Set(Array.from({ length: 240 }, (_, i) => at(rate, i / 240).u_step)).size
    expect([steps(0.01), steps(0.5), steps(1), steps(4.1)]).toEqual([1, 2, 3, 12])
    expect(at(0.01, 0.25).u_cycle).toBeCloseTo(0.25)
    expect(at(1, 0.5)).toMatchObject({ u_step: 1, u_loop: 0.5, u_moving: 1 })
  })

  it('starts each step on its frame, and ends the loop at its beginning', () => {
    for (let i = 0; i < 72; i++) expect(at(8, i / 72), `frame ${i}`).toMatchObject({ u_step: Math.floor(i / 3) })
    expect(at(8, 1)).toEqual(at(8, 0))
    expect(at(8, 0)).toEqual({ u_cycle: 0, u_step: 0, u_loop: 0, u_moving: 1 })
  })
})

describe('motion in a recipe', () => {
  it('is left out at its default', () => {
    expect(recipe()).not.toHaveProperty('motion')
    expect(recipe({})).not.toHaveProperty('motion')
    expect(recipe({ seconds: 3, effects: [] })).not.toHaveProperty('motion')
  })

  it('keeps its length, and its effects in the order they apply with every setting', () => {
    expect(recipe({ seconds: 5 }).motion).toEqual({ seconds: 5, effects: [] })
    expect(recipe({ effects: [{ id: 'sway', params: { rate: 0 } }, { id: 'blink' }] }).motion).toEqual({
      seconds: 3,
      effects: [
        { id: 'blink', params: { rate: 1 } },
        { id: 'sway', params: { rate: 0 } },
      ],
    })
  })

  it('refuses what it does not know, naming the field', () => {
    expect(refused({ speed: 1 })).toBe('motion.speed')
    expect(refused({ seconds: 0 })).toBe('motion.seconds')
    expect(refused({ seconds: 11 })).toBe('motion.seconds')
    expect(refused({ seconds: 2.5 })).toBe('motion.seconds')
    expect(refused({ effects: {} })).toBe('motion.effects')
    expect(refused({ effects: [{ id: 'spin' }] })).toBe('motion.effects[0].id')
    expect(refused({ effects: [{ id: 'blink' }, { id: 'blink' }] })).toBe('motion.effects[1].id')
    expect(refused({ effects: [{ id: 'blink', params: { rate: 25 } }] })).toBe('motion.effects[0].params.rate')
  })
})
