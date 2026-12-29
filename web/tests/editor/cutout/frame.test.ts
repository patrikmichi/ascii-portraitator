import { upright } from '../../../src/editor/frame/turn'
import { turnedPhoto } from '../../../src/engine'
import { describe, expect, it, vi } from 'vitest'
import { fitFace, inside, masked, moved, reshaped, zoomed, zoomOf, fitSubject, aspects, bounded, resized, swapped, type Frame } from '../../../src/editor/frame/crop'
import { checkCrop, subjectCrop } from '../../../src/engine'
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
  it('fits the bounds of a subject clear of the edges to the ratio, with room around them', () => {
    // Padding of 0.1 widens the bounds by an eighth on each side.
    expect(subjectCrop(cutout(50, 10, 40, 80), '1:1', 0.1)).toEqual({ x: 20, y: 0, width: 100, height: 100 })
    expect(subjectCrop(cutout(50, 20, 40, 40), 'original', 0)).toEqual({ x: 30, y: 20, width: 80, height: 40 })
    // Room beyond an edge the subject does not reach stays.
    expect(subjectCrop(cutout(1, 1, 40, 40), '1:1', 0.1)).toEqual({ x: -4, y: -4, width: 50, height: 50 })
  })

  it.each([
    ['left', cutout(0, 30, 40, 40), { x: 0, y: 25 }],
    ['top', cutout(80, 0, 40, 40), { x: 75, y: 0 }],
    ['right', cutout(160, 30, 40, 40), { x: 150, y: 25 }],
    ['bottom', cutout(80, 60, 40, 40), { x: 75, y: 50 }],
  ])('keeps a subject cut by the %s edge against it', (_, image, at) => {
    expect(subjectCrop(image, '1:1', 0.1)).toEqual({ ...at, width: 50, height: 50 })
  })

  it('is no longer than the photo between two edges that both cut the subject', () => {
    expect(subjectCrop(cutout(80, 0, 40, 100), '1:1')).toEqual({ x: 50, y: 0, width: 100, height: 100 })
    expect(subjectCrop(cutout(0, 80, 200, 20), '16:9', 0.1)).toEqual({ x: 0, y: -12.5, width: 200, height: 112.5 })
  })

  it('takes a photo with nothing hidden for no cutout, and keeps room around all of it', () => {
    expect(subjectCrop(cutout(0, 0, 200, 100), '1:1', 0.1)).toEqual({ x: -25, y: -75, width: 250, height: 250 })
  })

  it('counts the mask and refuses one that hides everything', () => {
    const whole = cutout(0, 0, 200, 100)
    const data = new Uint8Array(200 * 100)
    data.fill(255, 0, 200 * 50)
    expect(subjectCrop(masked(whole, { ...photo, data }), '4:5', 0)).toEqual({ x: 0, y: 0, width: 200, height: 250 })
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

it('looks for the subject in slices, between which the page does its other work', async () => {
  // Every look at the clock finds that 10ms have passed.
  let time = 0
  vi.spyOn(performance, 'now').mockImplementation(() => (time += 10))
  let turns = 0
  let looking = true
  const turn = () => {
    turns++
    if (looking) setTimeout(turn)
  }
  setTimeout(turn)
  const image = { width: 40, height: 40, data: new Uint8ClampedArray(6400).fill(255) }
  await fitSubject(image, undefined, '1:1')
  looking = false
  vi.restoreAllMocks()
  expect(turns).toBeGreaterThan(30)
})

it('finds nothing to fit to in a cutout that holds no subject', async () => {
  const image = { width: 4, height: 4, data: new Uint8ClampedArray(64).fill(255) }
  const none = { width: 4, height: 4, data: new Uint8Array(16) }
  expect(await fitSubject(image, none, '1:1')).toBeUndefined()
  expect((await fitSubject(image, undefined, '1:1'))?.aspect).toBe('1:1')
})

it('resizes from a corner, keeping the shape and the opposite corner', () => {
  const frame = { aspect: '1:1' as const, crop: { x: 100, y: 100, width: 200, height: 200 } }
  expect(resized(frame, photo, 'se', 100, 10).crop).toEqual({ x: 100, y: 100, width: 300, height: 300 })
  expect(resized(frame, photo, 'nw', 50, 0).crop).toEqual({ x: 150, y: 150, width: 150, height: 150 })
  expect(resized(frame, photo, 'ne', 0, -100).crop).toEqual({ x: 100, y: 0, width: 300, height: 300 })
  expect(resized(frame, photo, 'sw', 1000, -1000).crop.width).toBe(16)
})

describe('a free frame', () => {
  const photo = { width: 400, height: 200 }
  const frame = { aspect: 'free' as const, crop: { x: 100, y: 50, width: 200, height: 100 } }

  it('takes each side as it is dragged, and stops short of nothing', () => {
    expect(resized(frame, photo, 'e', 40, 999).crop).toEqual({ x: 100, y: 50, width: 240, height: 100 })
    expect(resized(frame, photo, 'nw', 50, -10).crop).toEqual({ x: 150, y: 40, width: 150, height: 110 })
    expect(resized(frame, photo, 'w', 1000, 0).crop).toEqual({ x: 284, y: 50, width: 16, height: 100 })
  })

  it('keeps its shape when asked to, about the middle of the sides not dragged', () => {
    expect(resized(frame, photo, 'e', 100, 0, true).crop).toEqual({ x: 100, y: 25, width: 300, height: 150 })
    expect(resized(frame, photo, 's', 0, 50, true).crop).toEqual({ x: 50, y: 50, width: 300, height: 150 })
  })

  it('is what freeing a locked frame gives, and zooms and fits in its own shape', () => {
    const square = reshaped(undefined, photo, '1:1')!
    expect(reshaped(square, photo, 'free')).toEqual({ aspect: 'free', crop: square.crop })
    const close = zoomed(frame, photo, 400)
    expect([close.aspect, close.crop.width / close.crop.height]).toEqual(['free', 2])
    expect(zoomOf(close, photo)).toBe(400)
    const face = { box: { x: 180, y: 60, width: 40, height: 40 }, eyes: [], mouth: {}, score: 1 } as unknown as Face
    const fitted = fitFace(photo, [face], 'free', { x: 0, y: 0, width: 50, height: 100 })
    expect(fitted.crop.width / fitted.crop.height).toBeCloseTo(0.5)
  })

  it('turns from landscape to portrait and back, staying inside the photo', () => {
    const turned = swapped(frame, photo)
    expect(turned.crop).toEqual({ x: 150, y: 0, width: 100, height: 200 })
    expect(swapped(turned, photo).crop).toEqual(frame.crop)
    expect(swapped({ ...frame, aspect: '16:9' }, photo).aspect).toBe('9:16')
    expect(swapped({ ...frame, aspect: '5:4' }, photo).aspect).toBe('4:5')
    expect(swapped({ ...frame, aspect: 'original' }, photo).aspect).toBe('free')
  })
})

it('stops growing a crop where the renderer stops drawing it', () => {
  for (const [aspect, keep] of [['free', false], ['free', true], ['1:1', false]] as const) {
    let frame: Frame = { aspect, crop: { x: 0, y: 0, width: 100, height: 100 } }
    for (let press = 0; press < 40; press++) frame = resized(frame, photo, 'se', frame.crop.width * 0.1, frame.crop.width * 0.1, keep)
    expect(Math.max(frame.crop.width, frame.crop.height)).toBe(800)
    expect(() => checkCrop(frame.crop, photo)).not.toThrow()
  }
})

it('keeps the frame it has rather than fit the subject into a crop the renderer refuses', async () => {
  // A tall subject, in a shape ten times as wide as high.
  expect(await fitSubject(cutout(90, 10, 20, 80), undefined, 'free', { x: 0, y: 0, width: 200, height: 20 })).toBeUndefined()
})

it('fits a face and takes another shape within the renderer limits, whatever the shape was', () => {
  const thin = { x: 0, y: 0, width: 800, height: 4 }
  for (const each of [fitFace(photo, [face(10, 10, 90)], 'free', thin), swapped({ aspect: 'free', crop: thin }, photo)]) {
    expect(() => checkCrop(each.crop, photo)).not.toThrow()
  }
})

it('keeps both sides of a crop at least a pixel long, whatever is done to it', () => {
  for (const tiny of [{ width: 3, height: 3 }, { width: 1, height: 1 }, { width: 2000, height: 1 }, { width: 1, height: 900 }]) {
    const whole: Frame = { aspect: 'free', crop: { x: 0, y: 0, ...tiny } }
    for (const { value: aspect } of aspects) {
      const frame = reshaped(whole, tiny, aspect) ?? whole
      const zoom = zoomed(frame, tiny, 400)
      const made = [frame, zoom, swapped(zoom, tiny), moved(zoom, tiny, 5, 5), resized(zoom, tiny, 'se', -100, -100), resized(zoom, tiny, 'e', -100, 0, true), bounded(zoom, tiny)]
      for (const [index, { crop }] of made.entries()) {
        expect(() => checkCrop(crop, tiny), `${tiny.width}x${tiny.height} ${aspect} ${index}: ${crop.width}x${crop.height}`).not.toThrow()
      }
    }
  }
})

it('finds in a large photo, however it is turned, the crop that the turned picture itself gives', async () => {
  // A blob off the middle, with a thin line out of it.
  const [width, height] = [2400, 1800]
  const data = new Uint8ClampedArray(width * height * 4)
  const alpha = new Uint8Array(width * height)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (((x - 700) / 300) ** 2 + ((y - 600) / 400) ** 2 < 1 || (y >= 601 && y < 606 && x >= 700 && x < 1503)) alpha[y * width + x] = 255
      data[(y * width + x) * 4 + 3] = 255
    }
  }
  const image = { width, height, data }
  const mask = { width, height, data: alpha }
  for (const turn of [undefined, { rotate: 90 as const }, { flipX: true, straighten: 11 }]) {
    const upright = turnedPhoto({ image, mask, ...(turn && { turn }) })
    const made = subjectCrop(masked(upright.image, upright.mask), '4:5')
    const found = (await fitSubject(image, mask, '4:5', undefined, turn))!.crop
    for (const side of ['x', 'y', 'width', 'height'] as const) expect(Math.abs(found[side] - made[side]), side).toBeLessThan(3)
  }
})

it('hands a turned photo to be drawn without turning its pixels on the page', () => {
  const photo = { image: {} as ImageData }
  const turned = upright(photo as never, { rotate: 90 })
  expect(turned).toMatchObject({ turn: { rotate: 90 } })
  expect(turned.image).toBe(photo.image)
  expect(upright(photo as never, { rotate: 90 })).toBe(turned)
})

it('keeps a part of the subject thinner than the steps a large photo is looked at in', async () => {
  const [width, height] = [2000, 1600]
  const data = new Uint8ClampedArray(width * height * 4).fill(255)
  const alpha = new Uint8Array(width * height)
  for (let y = 600; y < 1000; y++) alpha.fill(255, y * width + 800, y * width + 1200)
  // One pixel wide and one high, far from the rest.
  for (let y = 700; y < 900; y++) alpha[y * width + 101] = 255
  alpha.fill(255, 101 * width + 900, 101 * width + 1100)
  const image = { width, height, data }
  const mask = { width, height, data: alpha }
  const found = (await fitSubject(image, mask, '1:1'))!.crop
  expect(found).toEqual(subjectCrop(masked(image, mask), '1:1'))
})
