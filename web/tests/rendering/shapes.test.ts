import { describe, expect, it } from 'vitest'
import { shapeMatcher, zoneCoverage } from '../../src/engine/shapeMatch'

/** Characters of 6 × 9 pixels: blank, a bar across the middle, a bar down the middle, and solid. */
function atlas() {
  const [width, height] = [6, 9]
  const marks = [() => false, (_: number, y: number) => y >= 3 && y < 6, (x: number) => x >= 2 && x < 4, () => true]
  const data = new Uint8Array(width * height * marks.length)
  marks.forEach((mark, c) => {
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) data[(c * height + y) * width + x] = mark(x, y) ? 255 : 0
    }
  })
  return { width, height, data }
}

describe('matching characters by shape', () => {
  const coverage = zoneCoverage(atlas())
  const match = shapeMatcher(coverage)

  it('measures each character in zones', () => {
    expect([...coverage.subarray(9, 18)]).toEqual([0, 0, 0, 1, 1, 1, 0, 0, 0])
    expect([...coverage.subarray(18, 27)]).toEqual([0, 1, 0, 0, 1, 0, 0, 1, 0])
  })

  it('takes the character whose shape fits, though brightness alone says another', () => {
    expect(match([0, 0, 0, 1, 1, 1, 0, 0, 0], 2)).toBe(1)
    expect(match([0, 1, 0, 0, 1, 0, 0, 1, 0], 1)).toBe(2)
  })

  it('keeps the character of the brightness for a flat cell', () => {
    for (const byTone of [0, 1, 2, 3]) expect(match(Array(9).fill(0.4), byTone)).toBe(byTone)
  })

  it('chooses only among the candidates', () => {
    expect(match([0, 0, 0, 1, 1, 1, 0, 0, 0], 0, [0, 2])).not.toBe(1)
  })
})
