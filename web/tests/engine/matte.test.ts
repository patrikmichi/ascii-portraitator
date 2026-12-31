import { expect, test } from 'vitest'
import { brushRadius, matteOf, mostPoints, mostStrokes, type MergeMask } from '../../src/engine'
import { painted, paintedLongest } from '../../src/engine/matte'

/** Four pixels in a row: the person is the left half, and the colors go from black to white. */
const bitmap = (values: number[], alpha: number[]) => ({
  width: values.length,
  height: 1,
  data: new Uint8ClampedArray(values.flatMap((value, i) => [value, value, value, alpha[i]!])),
})
const subject = bitmap([0, 0, 0, 0], [255, 255, 0, 0])
const photo = bitmap([0, 80, 175, 255], [255, 255, 255, 255])

const matte = (mask: Partial<MergeMask> & { source: MergeMask['source'] }) =>
  [...matteOf({ invert: false, softness: 0, ...mask }, subject, photo).data]

test.each<[string, Partial<MergeMask> & { source: MergeMask['source'] }, number[]]>([
  ['the person', { source: 'person' }, [255, 255, 0, 0]],
  ['the background', { source: 'background' }, [0, 0, 255, 255]],
  ['the person turned over', { source: 'person', invert: true }, [0, 0, 255, 255]],
  ['light areas', { source: 'light' }, [0, 0, 255, 255]],
  ['dark areas', { source: 'dark' }, [255, 255, 0, 0]],
  ['a gradient without softness', { source: 'gradient', angle: 90 }, [0, 0, 255, 255]],
  ['a gradient from the right', { source: 'gradient', angle: 270 }, [255, 255, 0, 0]],
  ['a gradient as soft as it gets', { source: 'gradient', angle: 90, softness: 1 }, [32, 96, 159, 223]],
  ['nothing painted', { source: 'shape', strokes: [] }, [0, 0, 0, 0]],
  ['a dot', { source: 'shape', strokes: [{ erase: false, radius: 0.1, points: [0.125, 0.5] }] }, [229, 0, 0, 0]],
  [
    'a line with a part taken away',
    {
      source: 'shape',
      strokes: [
        { erase: false, radius: 0.25, points: [0, 0.5, 1, 0.5] },
        { erase: true, radius: 0.1, points: [0.875, 0.5] },
      ],
    },
    [255, 255, 255, 26],
  ],
])('shows %s', (_, mask, expected) => {
  expect(matte(mask)).toEqual(expected)
})

test('softness spreads an edge', () => {
  const wide = bitmap(Array(100).fill(0), Array.from({ length: 100 }, (_, i) => (i < 50 ? 255 : 0)))
  const [hard, soft] = [0, 1].map((softness) => matteOf({ source: 'person', invert: false, softness }, wide, wide).data)
  expect(new Set(hard)).toEqual(new Set([0, 255]))
  expect(new Set(soft).size).toBeGreaterThan(8)
  expect([soft![0], soft![99]]).toEqual([255, 0])
})

/** The same shape, measured pixel by pixel against every line of every stroke. */
function measured(mask: MergeMask, width: number, height: number): number[] {
  return Array.from({ length: width * height }, (_, pixel) => {
    let value = 0
    for (const { erase, radius, points } of mask.strokes!) {
      const reach = radius * Math.max(width, height)
      let cover = 0
      for (let i = 0; i < Math.max(2, points.length) - 2 || i === 0; i += 2) {
        const [ax, ay] = [points[i]! * width, points[i + 1]! * height]
        const [dx, dy] = [(points[i + 2] ?? points[i]!) * width - ax, (points[i + 3] ?? points[i + 1]!) * height - ay]
        const [px, py] = [(pixel % width) + 0.5 - ax, Math.floor(pixel / width) + 0.5 - ay]
        const along = dx || dy ? Math.max(0, Math.min(1, (px * dx + py * dy) / (dx * dx + dy * dy))) : 0
        cover = Math.max(cover, Math.min(1, reach + 0.5 - Math.hypot(px - along * dx, py - along * dy)))
      }
      value = erase ? Math.min(value, 1 - cover) : Math.max(value, cover)
    }
    return value
  })
}

/** Numbers from 0 to 1 that are the same every time. */
function numbers(seed: number) {
  return () => (seed = (seed * 48271) % 2147483647) / 2147483647
}

const shapeOf = (strokes: number, points: number, radius: (i: number) => number, random: () => number): MergeMask => ({
  source: 'shape',
  invert: false,
  softness: 0,
  strokes: Array.from({ length: strokes }, (_, i) => ({
    erase: i % 3 === 2,
    radius: radius(i),
    points: Array.from({ length: points * 2 }, () => Math.round((random() * 1.4 - 0.2) * 1000) / 1000),
  })),
})

test.each([1, 2, 3, 4, 5])('a painted shape is what measuring every pixel against every line gives (%i)', (seed) => {
  const random = numbers(seed)
  const mask = shapeOf(9, 1 + (seed % 4), () => 0.002 + random() * 0.25, random)
  const got = painted(mask, 71, 53)
  const expected = measured(mask, 71, 53)
  expect(Math.max(...expected.map((value, i) => Math.abs(value - got[i]!)))).toBeLessThan(1e-4)
})

test.each<[string, number]>([
  ['the widest brush', 0.5],
  ['a middling brush', 0.05],
  ['the narrowest brush', 0.002],
])('the most a shape may hold costs rows of edges, not the pixels under %s', (_, radius) => {
  const mask = shapeOf(mostStrokes, mostPoints / mostStrokes, () => radius, numbers(7))
  const tally = { work: 0 }
  painted(mask, paintedLongest, paintedLongest, tally)
  // Every line against every pixel of its box would be thousands of millions.
  expect(tally.work).toBeLessThan(mostPoints * paintedLongest * 8)
})

test('a painted shape is drawn at a capped size, however large the picture', () => {
  const large = { width: 8192, height: 4096, data: new Uint8ClampedArray(0) }
  const mask = shapeOf(mostStrokes, mostPoints / mostStrokes, () => brushRadius.max, numbers(3))
  const matte = matteOf(mask, large, large)
  expect([matte.width, matte.height, matte.data.length]).toEqual([1024, 512, 1024 * 512])
})
