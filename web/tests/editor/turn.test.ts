import { expect, it } from 'vitest'
import { orientation, type Turn } from '../../src/engine'
import type { Frame } from '../../src/editor/frame/crop'
import { changing, matrix, mirrored, onPhoto, rotated, turnedSize, type Turned } from '../../src/editor/frame/turn'

const image = { width: 400, height: 300 }
const turns: Turn[] = [{}, { rotate: 90 }, { rotate: 270, flipX: true }, { flipY: true, straighten: 12 }, { rotate: 180, straighten: -30 }]

/** Where a point of the photo lies in the crop, from 0 to 1 across and down. */
function within(turn: Turn | undefined, { crop }: Frame) {
  const { x, y } = orientation(image, turn).toTurned({ x: 150, y: 90 })
  return [(x - crop.x) / crop.width, (y - crop.y) / crop.height]
}

const frameOf = (turn: Turn): Frame => {
  const { width, height } = turnedSize(image, turn)
  return { aspect: '4:5', crop: { x: width * 0.1, y: height * 0.2, width: width * 0.4, height: width * 0.5 } }
}

it('keeps the crop on the same part of the photo through quarter turns and mirrors', () => {
  for (const turn of turns) {
    const frame = frameOf(turn)
    const [across, down] = within(turn, frame)
    const expected: [Turned, number, number][] = [
      [rotated(image, turn, frame, 90), 1 - down!, across!],
      [rotated(image, turn, frame, 270), down!, 1 - across!],
      [mirrored(image, turn, frame, 'x'), 1 - across!, down!],
      [mirrored(image, turn, frame, 'y'), across!, 1 - down!],
    ]
    for (const [next, x, y] of expected) {
      const [nowX, nowY] = within(next.turn, next.frame!)
      expect(nowX).toBeCloseTo(x, 6)
      expect(nowY).toBeCloseTo(y, 6)
    }
  }
})

it('turns the shape of the crop with the photo', () => {
  expect(rotated(image, {}, frameOf({}), 90).frame!.aspect).toBe('5:4')
  expect(mirrored(image, {}, frameOf({}), 'x').frame!.aspect).toBe('4:5')
  expect(rotated(image, {}, { ...frameOf({}), aspect: 'original' }, 90).frame!.aspect).toBe('original')
})

it('is no turn once four quarters or two mirrors have undone each other', () => {
  let turn: Turn | undefined
  for (let i = 0; i < 4; i++) turn = rotated(image, turn, undefined, 90).turn
  expect(turn).toBeUndefined()
  expect(mirrored(image, mirrored(image, {}, undefined, 'x').turn, undefined, 'x').turn).toBeUndefined()
  expect(changing({ rotate: 0, flipX: false, straighten: 0 })).toBeUndefined()
})

it('lays the photo on a canvas as the engine turns it', () => {
  for (const turn of turns) {
    const [a, b, c, d, e, f] = matrix(image, turn)
    const { x, y } = orientation(image, turn).toTurned({ x: 37, y: 211 })
    expect(a * 37 + c * 211 + e).toBeCloseTo(x, 6)
    expect(b * 37 + d * 211 + f).toBeCloseTo(y, 6)
  }
})

it('gives a brush stroke on the turned picture in the pixels of the photo', () => {
  for (const turn of turns) {
    const { toTurned, scale } = orientation(image, turn)
    const [one, other] = [toTurned({ x: 10, y: 20 }), toTurned({ x: 300, y: 250 })]
    const stroke = onPhoto(image, turn, [one.x, one.y, other.x, other.y], 8 * scale)
    expect(stroke.radius).toBeCloseTo(8, 6)
    stroke.points.forEach((value, i) => expect(value).toBeCloseTo([10, 20, 300, 250][i]!, 6))
  }
})
