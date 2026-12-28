import { resample } from '../../../src/engine'
import { expect, it } from 'vitest'
import { full, isEmpty, paint, resizeMask } from '../../../src/editor/cutout/mask'

const none = { width: 40, height: 20, data: new Uint8Array(800) }
const at = (mask: { data: Uint8Array }, x: number, y: number) => mask.data[y * 40 + x]

it('paints a stroke along its points and leaves the base as it was', () => {
  const restored = paint(none, [{ erase: false, radius: 4, points: [5, 10, 30, 10] }])
  expect([at(restored, 5, 10), at(restored, 17, 10), at(restored, 30, 10), at(restored, 17, 2)]).toEqual([255, 255, 255, 0])
  expect(at(restored, 17, 6)).toBeGreaterThan(0)
  expect(at(restored, 17, 6)).toBeLessThan(255)
  expect(none.data.every((value) => value === 0)).toBe(true)

  const erased = paint(restored, [{ erase: true, radius: 4, points: [17, 10] }])
  expect([at(erased, 17, 10), at(erased, 30, 10)]).toEqual([0, 255])
})

it('applies strokes in their order and clips them to the photo', () => {
  const mask = paint(full(none), [
    { erase: true, radius: 100, points: [0, 0] },
    { erase: false, radius: 4, points: [39, 19, 60, 40] },
  ])
  expect([at(mask, 0, 0), at(mask, 39, 19)]).toEqual([0, 255])
})

it('takes a mask of nearly nothing for no subject', () => {
  expect(isEmpty(none)).toBe(true)
  expect(isEmpty(full(none))).toBe(false)
})

it('resizes a mask with its subject', () => {
  const half = paint(none, [{ erase: false, radius: 8, points: [8, 10] }])
  const small = resizeMask(half, 20, 10)
  expect(small.data).toHaveLength(200)
  expect([small.data[5 * 20 + 4], small.data[5 * 20 + 18]]).toEqual([255, 0])
})

it('resizes a mask to the average of the area each pixel covers, as a picture is resized', () => {
  const [width, height] = [37, 23]
  const data = Uint8Array.from({ length: width * height }, (_, i) => (i * 7919) % 256)
  const gray = new Uint8ClampedArray(width * height * 4).fill(255)
  for (let i = 0; i < data.length; i++) gray[i * 4] = data[i]!
  for (const [across, down] of [[10, 7], [37, 23], [50, 31]] as const) {
    const picture = resample({ width, height, data: gray }, across, down).data
    expect(resizeMask({ width, height, data }, across, down).data).toEqual(Uint8Array.from({ length: across * down }, (_, i) => picture[i * 4]!))
  }
})
