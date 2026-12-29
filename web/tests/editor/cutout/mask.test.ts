import { expect, it } from 'vitest'
import { brushing, full } from '../../../src/editor/cutout/mask'

const none = { width: 40, height: 20, data: new Uint8Array(800) }
const at = (mask: { data: Uint8Array }, x: number, y: number) => mask.data[y * 40 + x]

it('paints a stroke along its points and leaves the base as it was', () => {
  const restored = brushing(none)([{ erase: false, radius: 4, points: [5, 10, 30, 10] }])
  expect([at(restored, 5, 10), at(restored, 17, 10), at(restored, 30, 10), at(restored, 17, 2)]).toEqual([255, 255, 255, 0])
  expect(at(restored, 17, 6)).toBeGreaterThan(0)
  expect(at(restored, 17, 6)).toBeLessThan(255)
  expect(none.data.every((value) => value === 0)).toBe(true)

  const erased = brushing(restored)([{ erase: true, radius: 4, points: [17, 10] }])
  expect([at(erased, 17, 10), at(erased, 30, 10)]).toEqual([0, 255])
})

it('applies strokes in their order and clips them to the photo', () => {
  const mask = brushing(full(none))([
    { erase: true, radius: 100, points: [0, 0] },
    { erase: false, radius: 4, points: [39, 19, 60, 40] },
  ])
  expect([at(mask, 0, 0), at(mask, 39, 19)]).toEqual([0, 255])
})

it('paints only what was added, and all of it again once a stroke is taken back', () => {
  const brush = brushing(none)
  const one = { erase: false, radius: 6, points: [8, 10] }
  const two = { erase: false, radius: 6, points: [30, 10] }
  const first = brush([one])
  const both = brush([one, two])
  expect([at(first, 30, 10), at(both, 8, 10), at(both, 30, 10)]).toEqual([0, 255, 255])
  expect(brush([one]).data).toEqual(first.data)
  expect(brush([two]).data).toEqual(brushing(none)([two]).data)
  expect(none.data.every((value) => value === 0)).toBe(true)
})
