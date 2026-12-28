import { describe, expect, it } from 'vitest'
import { addPoint, movePoint, removePoint, roomiestInput } from '../../src/editor/inspector/curvePoints'
import type { Curve } from '../../src/engine'

const straight: Curve = [[0, 0], [255, 255]]
const bent: Curve = [[0, 0], [100, 120], [255, 255]]

describe('the points of a curve', () => {
  it('move in whole tones, between their neighbors and inside the graph', () => {
    expect(movePoint(bent, 1, 90.4, 300)).toEqual([[0, 0], [90, 255], [255, 255]])
    expect(movePoint(bent, 1, 400, -3)).toEqual([[0, 0], [254, 0], [255, 255]])
    expect(movePoint(bent, 0, 200, 10)).toEqual([[99, 10], [100, 120], [255, 255]])
    expect(movePoint([[0, 0], [0.5, 1], [1, 2]], 1, 9, 9)).toEqual([[0, 0], [0.5, 9], [1, 2]])
  })

  it('are added in the order of their inputs, eight at most, and one to an input', () => {
    expect(addPoint(straight, 64, 80)).toEqual({ points: [[0, 0], [64, 80], [255, 255]], at: 1 })
    expect(addPoint(bent, 100.4, 9)).toEqual({ points: bent, at: 1 })
    const full: Curve = Array.from({ length: 8 }, (_, i) => [i * 30, i * 30])
    expect(addPoint(full, 15, 15)).toBeUndefined()
  })

  it('are removed, all but the two ends', () => {
    expect(removePoint(bent, 1)).toEqual(straight)
    expect(removePoint(bent, 0)).toBe(bent)
    expect(removePoint(bent, 2)).toBe(bent)
  })

  it('have most room in the middle of the widest gap between their inputs', () => {
    expect(roomiestInput(straight)).toBe(128)
    expect(roomiestInput(bent)).toBe(178)
  })
})

it('finds room for a point before the first and after the last, where the ends leave none between', () => {
  expect(roomiestInput([[100, 0], [101, 255]])).toBe(179)
  expect(roomiestInput([[200, 0], [201, 255]])).toBe(100)
  expect(roomiestInput([[0, 0], [255, 255]])).toBe(128)
})
