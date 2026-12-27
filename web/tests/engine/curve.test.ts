import { describe, expect, it } from 'vitest'
import { curvesPresets, parseRecipe } from '../../src/effects'
import { curveFunction, sameValue, type Curve } from '../../src/engine'

const inputs = Array.from({ length: 256 }, (_, x) => x)
const recipe = (params: object) =>
  parseRecipe({ version: 1, style: { id: 'ascii' }, post: [{ id: 'curves', params }] })

describe('curves', () => {
  it('is the identity for a straight line', () => {
    const curve = curveFunction([
      [0, 0],
      [255, 255],
    ])
    expect(inputs.map((x) => Math.round(curve(x)))).toEqual(inputs)
  })

  it('passes through its points and never goes beyond the two it is between', () => {
    const points: Curve = [
      [0, 30],
      [40, 200],
      [60, 205],
      [200, 40],
      [230, 40],
      [255, 255],
    ]
    const curve = curveFunction(points)
    for (const [x, y] of points) expect(curve(x)).toBeCloseTo(y, 6)
    points.slice(1).forEach(([right, high], i) => {
      const [left, low] = points[i]!
      let before = low
      for (let x = left; x <= right; x += 0.25) {
        const value = curve(x)
        expect(value).toBeGreaterThanOrEqual(Math.min(low, high) - 1e-9)
        expect(value).toBeLessThanOrEqual(Math.max(low, high) + 1e-9)
        expect((value - before) * Math.sign(high - low)).toBeGreaterThanOrEqual(-1e-9)
        before = value
      }
    })
  })

  it('keeps the value of the end points beyond them', () => {
    const curve = curveFunction([
      [50, 10],
      [200, 240],
    ])
    expect([curve(0), curve(255)]).toEqual([10, 240])
  })

  it('takes points from a recipe and keeps them as JSON', () => {
    const rgb = [
      [0, 20],
      [128.5, 140],
      [255, 255],
    ]
    const read = recipe({ rgb })
    expect(read.post[0]!.params.rgb).toEqual(rgb)
    expect(parseRecipe(JSON.parse(JSON.stringify(read)))).toEqual(read)
    expect(curvesPresets.map((each) => recipe(each.params).post[0]!.params)).toEqual(
      curvesPresets.map((each) => each.params),
    )
  })

  it.each([
    ['0,0 255,255', 'must be a list of 2 to 8 points'],
    [[[0, 0]], 'must be a list of 2 to 8 points'],
    [inputs.slice(0, 9).map((x) => [x, x]), 'must be a list of 2 to 8 points'],
    [[[0, 0], [255]], 'rgb[1]: must be a point'],
    [[[0, 0], [256, 0]], 'rgb[1][0]: must be a number from 0 to 255'],
    [[[0, -1], [255, 0]], 'rgb[0][1]: must be a number from 0 to 255'],
    [[[10, 0], [10, 255]], 'rgb[1][0]: must be above the x'],
  ])('refuses %j', (rgb, problem) => {
    expect(() => recipe({ rgb })).toThrow(problem)
  })

  it('compares curves by their points', () => {
    expect(sameValue([[0, 0]], [[0, 0]])).toBe(true)
    expect(sameValue([[0, 0]], [[0, 1]])).toBe(false)
    expect(sameValue('a', 'a')).toBe(true)
    expect(sameValue(1, [[0, 0]])).toBe(false)
  })
})
