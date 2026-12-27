import { describe, expect, it } from 'vitest'
import { fitFace, inside, masked, moved, reshaped, zoomed, zoomOf } from '../../../src/editor/frame/crop'
import { subjectCrop } from '../../../src/engine'
import type { Face } from '../../../src/portrait/types'

const photo = { width: 200, height: 100 }

/** A transparent photo with one opaque rectangle. */
function cutout(left: number, top: number, width: number, height: number) {
  const data = new Uint8ClampedArray(photo.width * photo.height * 4)
  for (let y = top; y < top + height; y++) {
    for (let x = left; x < left + width; x++) data[(y * photo.width + x) * 4 + 3] = 255
  }
  return { ...photo, data }
}

const face = (x: number, y: number, size: number): Face => ({
  box: { x, y, width: size, height: size },
  eyes: [{ x, y }, { x, y }],
  mouth: { x, y },
  score: 1,
})

describe('fitting the subject', () => {
  it('fits its bounds to the ratio with room around them', () => {
    // Padding of 0.1 widens the bounds by an eighth on each side.
    expect(subjectCrop(cutout(50, 20, 40, 80), '1:1', 0.1)).toEqual({ x: 20, y: 10, width: 100, height: 100 })
    expect(subjectCrop(cutout(50, 20, 40, 40), 'original', 0)).toEqual({ x: 30, y: 20, width: 80, height: 40 })
  })

  it('counts the mask and refuses one that hides everything', () => {
    const whole = cutout(0, 0, 200, 100)
    const data = new Uint8Array(200 * 100)
    data.fill(255, 0, 200 * 50)
    expect(subjectCrop(masked(whole, { ...photo, data }), '4:5', 0).height).toBe(250)
    expect(() => subjectCrop(masked(whole, { ...photo, data: new Uint8Array(200 * 100) }), '1:1')).toThrow('empty')
  })
})

describe('the frame', () => {
  it('is the largest of its ratio at 100 percent, also of a photo whose size a spread loses', () => {
    const image = Object.create({ width: 200, height: 100 }) as typeof photo
    expect(inside(image, '1:1')).toEqual({ x: 50, y: 0, width: 100, height: 100 })
    expect(reshaped(undefined, image, '1:1')).toEqual({ aspect: '1:1', crop: { x: 50, y: 0, width: 100, height: 100 } })
  })

  it('zooms around its center and stays over the photo', () => {
    const frame = reshaped(undefined, photo, '1:1')!
    const close = zoomed(frame, photo, 200)
    expect(close.crop).toEqual({ x: 75, y: 25, width: 50, height: 50 })
    expect(zoomOf(close, photo)).toBe(200)
    expect(moved(close, photo, 500, -500).crop).toEqual({ x: 150, y: 0, width: 50, height: 50 })
    // Wider than the photo, it keeps the photo inside.
    expect(moved(zoomed(frame, photo, 25), photo, 500, 0).crop.x).toBe(0)
    expect(reshaped(close, photo, 'original')).toBeUndefined()
  })

  it('puts the largest face in the upper middle, inside the photo', () => {
    const { crop } = fitFace(photo, [face(10, 10, 9), face(90, 30, 18)], '1:1')
    expect(crop.height).toBe(40)
    expect(crop.x + crop.width / 2).toBe(99)
    expect(crop.y + crop.height / 2).toBe(41)
    const big = fitFace(photo, [face(0, 0, 90)], '9:16').crop
    expect([big.x, big.y, big.height]).toEqual([16.875, 0, 100])
  })
})
