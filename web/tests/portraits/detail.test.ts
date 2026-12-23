import { describe, expect, it } from 'vitest'
import type { Bitmap } from '../../src/engine'
import { enhanceFaces } from '../../src/portrait/detail'
import type { Face } from '../../src/portrait/types'

const face: Face = {
  box: { x: 60, y: 60, width: 80, height: 80 },
  eyes: [
    { x: 80, y: 85 },
    { x: 120, y: 85 },
  ],
  mouth: { x: 100, y: 125 },
  score: 1,
}

/** Faint vertical stripes, everywhere opaque. */
function stripes(width: number, height: number): Bitmap {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < width * height; i++) {
    const value = (i % width) % 8 < 4 ? 110 : 140
    data.set([value, value, value, 255], i * 4)
  }
  return { width, height, data }
}

const whole = { x: 0, y: 0, width: 200, height: 200 }
const step = (image: Bitmap, x: number, y: number) =>
  Math.abs(image.data[(y * image.width + x) * 4]! - image.data[(y * image.width + x - 1) * 4]!)

describe('face detail', () => {
  const frame = stripes(200, 200)

  it.each([
    ['at strength 0', [face], 0],
    ['without a face', [], 0.5],
    ['with a face outside the frame', [{ ...face, box: { x: 900, y: 900, width: 80, height: 80 }, eyes: [{ x: 920, y: 925 }, { x: 960, y: 925 }] as const, mouth: { x: 940, y: 965 } }], 0.5],
  ])('leaves the frame as it is %s', (_, faces, strength) => {
    expect(enhanceFaces(frame, faces, whole, strength)).toBe(frame)
  })

  it('raises contrast at the eyes and mouth, more so when stronger, and nowhere far from the face', () => {
    const half = enhanceFaces(frame, [face], whole, 0.5)
    const full = enhanceFaces(frame, [face], whole, 1)
    for (const { x, y } of [...face.eyes, face.mouth]) {
      expect(step(half, x, y)).toBeGreaterThan(1.5 * step(frame, x, y))
      expect(step(full, x, y)).toBeGreaterThan(step(half, x, y))
    }
    for (const row of [0, 199]) {
      expect(half.data.subarray(row * 800, (row + 1) * 800)).toEqual(frame.data.subarray(row * 800, (row + 1) * 800))
    }
  })

  it('places the face by the crop that the frame shows', () => {
    const half = enhanceFaces(stripes(100, 100), [face], { x: 50, y: 50, width: 100, height: 100 }, 0.5)
    expect(step(half, 32, 35)).toBeGreaterThan(30)
    expect(step(half, 96, 96)).toBe(step(stripes(100, 100), 96, 96))
  })

  it('stays at the face in a frame with another scale across than down', () => {
    // A crop of 51 by 4096 pixels in a frame of 26 by 2048.
    const narrow = { x: 0, y: 0, width: 51, height: 4096 }
    const low: Face = {
      box: { x: 5, y: 3480, width: 40, height: 40 },
      eyes: [{ x: 15, y: 3496 }, { x: 35, y: 3496 }],
      mouth: { x: 25, y: 3512 },
      score: 1,
    }
    const before = stripes(26, 2048)
    const after = enhanceFaces(before, [low], narrow, 1)
    const changed = Array.from({ length: 2048 }, (_, y) => y).filter((y) =>
      after.data.subarray(y * 104, (y + 1) * 104).some((value, i) => value !== before.data[y * 104 + i]),
    )
    expect((changed[0]! + changed.at(-1)!) / 2).toBeGreaterThan(1744)
    expect((changed[0]! + changed.at(-1)!) / 2).toBeLessThan(1756)
  })
})

it('keeps the hue of a color close to the end of its range', () => {
  const frame = stripes(200, 200)
  for (let i = 0; i < frame.data.length; i += 4) {
    const value = frame.data[i]!
    frame.data.set([value + 115, value + 40, value], i)
  }
  const { data } = enhanceFaces(frame, [face], whole, 1)
  for (let i = 0; i < data.length; i += 4) {
    expect(data[i]! - data[i + 1]!).toBe(75)
    expect(data[i + 1]! - data[i + 2]!).toBe(40)
  }
})
