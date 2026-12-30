import { expect, test } from 'vitest'
import { matteOf, type MergeMask } from '../../src/engine'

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
