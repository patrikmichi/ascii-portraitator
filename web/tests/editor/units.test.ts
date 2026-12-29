import { expect, it } from 'vitest'
import { unitOf } from '../../src/editor/inspector/units'

it('reads a direction in degrees, a fraction as a percentage, and a count as it is', () => {
  expect(unitOf({ id: 'angle', min: 0, max: 180 })).toEqual({ suffix: '°', scale: 1 })
  expect(unitOf({ id: 'radius', min: 0.004, max: 0.05 })).toEqual({ suffix: '%', scale: 100 })
  expect(unitOf({ id: 'columns', min: 20, max: 300, integer: true })).toEqual({ suffix: '', scale: 1 })
  expect(unitOf({ id: 'coarseness', min: 0.5, max: 4 })).toEqual({ suffix: '', scale: 1 })
})

it('reads a turn of the hues in degrees and a saturation as a percentage', () => {
  expect(unitOf({ id: 'hue', min: -180, max: 180 })).toEqual({ suffix: '°', scale: 1 })
  expect(unitOf({ id: 'saturation', min: 0, max: 2 })).toEqual({ suffix: '%', scale: 100 })
})
