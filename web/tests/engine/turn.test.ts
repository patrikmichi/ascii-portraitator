import { describe, expect, it } from 'vitest'
import { orientation, turnedPhoto, turnedBy, type Bitmap, type Turn } from '../../src/engine'
import { cutout } from '../../src/engine/renderer'

const size = { width: 4, height: 3 }

/** A photo whose red is the pixel's column and green its row, with a mask of the pixel's index. */
function numbered(width = 4, height = 3) {
  const data = new Uint8ClampedArray(width * height * 4)
  const mask = { width, height, data: new Uint8Array(width * height) }
  for (let i = 0; i < width * height; i++) {
    data.set([i % width, Math.floor(i / width), 0, 255], i * 4)
    mask.data[i] = i
  }
  return { image: { width, height, data }, mask }
}

const at = ({ width, data }: Bitmap, x: number, y: number) => [data[(y * width + x) * 4], data[(y * width + x) * 4 + 1]]

describe('a turned photo', () => {
  it('is the photo itself without a turn', () => {
    const photo = { ...numbered(), turn: { rotate: 0, straighten: 0 } as Turn }
    const result = turnedPhoto(photo)
    expect(result.image).toBe(photo.image)
    expect(result.mask).toBe(photo.mask)
  })

  it.each<[Turn, number, number, [number, number]]>([
    // The turn, the size it gives, and where the top left pixel of the result comes from.
    [{ rotate: 90 }, 3, 4, [0, 2]],
    [{ rotate: 180 }, 4, 3, [3, 2]],
    [{ rotate: 270 }, 3, 4, [3, 0]],
    [{ flipX: true }, 4, 3, [3, 0]],
    [{ flipY: true }, 4, 3, [0, 2]],
    [{ rotate: 90, flipX: true }, 3, 4, [0, 0]],
  ])('%o moves whole pixels, the mask with them', (turn, width, height, first) => {
    const { image, mask } = turnedPhoto({ ...numbered(), turn })
    expect([image.width, image.height, mask!.width, mask!.height]).toEqual([width, height, width, height])
    expect(at(image, 0, 0)).toEqual(first)
    expect(mask!.data[0]).toBe(first[1] * 4 + first[0])
    expect([...mask!.data].sort((a, b) => a - b)).toEqual([...numbered().mask.data])
  })

  it('is made once, however often it is asked for', () => {
    const photo = { ...numbered(), faces: [], turn: { rotate: 90 } as Turn }
    const first = turnedPhoto(photo)
    const again = turnedPhoto({ ...photo, turn: { rotate: 90 } })
    expect(again.image).toBe(first.image)
    expect(again.mask).toBe(first.mask)
    expect(again.faces).toBe(first.faces)
    expect(turnedPhoto({ ...photo, turn: { rotate: 180 } }).image).not.toBe(first.image)
  })

  it('keeps faces on their pixels, the eyes from the left', () => {
    const face = { box: { x: 1, y: 0, width: 2, height: 1 }, eyes: [{ x: 1, y: 1 }, { x: 3, y: 1 }], mouth: { x: 2, y: 2 }, score: 1 } as const
    const [turned] = turnedPhoto({ ...numbered(), faces: [face], turn: { flipX: true } }).faces!
    expect(turned).toEqual({ box: { x: 1, y: 0, width: 2, height: 1 }, eyes: [{ x: 1, y: 1 }, { x: 3, y: 1 }], mouth: { x: 2, y: 2 }, score: 1 })
    const [quarter] = turnedPhoto({ ...numbered(), faces: [face], turn: { rotate: 90 } }).faces!
    expect(quarter!.box).toEqual({ x: 2, y: 1, width: 1, height: 2 })
    expect(quarter!.mouth).toEqual({ x: 1, y: 2 })
  })

  it('takes the colors under a straightened mask from the subject alone, and keeps the photo whole', () => {
    // A black square that the mask keeps, on a red ground that it discards.
    const data = new Uint8ClampedArray(100 * 100 * 4)
    const mask = { width: 100, height: 100, data: new Uint8Array(100 * 100) }
    for (let i = 0; i < 100 * 100; i++) {
      const inside = Math.abs((i % 100) - 49.5) < 20 && Math.abs(Math.floor(i / 100) - 49.5) < 20
      data.set([inside ? 0 : 255, 0, 0, 255], i * 4)
      mask.data[i] = inside ? 255 : 0
    }
    const result = turnedPhoto({ image: { width: 100, height: 100, data }, mask, turn: { straighten: 17 } })
    let edge = 0
    let reddest = 0
    let ground = 0
    for (let i = 0; i < 100 * 100; i++) {
      const kept = result.mask!.data[i]!
      if (kept > 0 && kept < 255) edge++
      if (kept > 0) reddest = Math.max(reddest, result.foreground!.data[i * 4]!)
      ground = Math.max(ground, result.image.data[i * 4]!)
    }
    expect(edge).toBeGreaterThan(100)
    expect(reddest).toBe(0)
    expect(ground).toBe(255)
  })

  it('covers no more once straightened than the photo and its mask do together', () => {
    // Clear where the mask keeps and opaque where it does not, so that nothing of it shows.
    const data = new Uint8ClampedArray(100 * 100 * 4)
    const mask = { width: 100, height: 100, data: new Uint8Array(100 * 100) }
    for (let i = 0; i < 100 * 100; i++) {
      const kept = ((i % 100) + Math.floor(i / 100)) % 2 === 0
      data.set([255, 0, 0, kept ? 0 : 255], i * 4)
      mask.data[i] = kept ? 255 : 0
    }
    const { data: covered } = cutout(turnedPhoto({ image: { width: 100, height: 100, data }, mask, turn: { straighten: 17 } }))
    expect(Math.max(...covered.filter((_, i) => i % 4 === 3))).toBe(0)
  })

  it('turns a copy of about the size asked for, and the whole photo where none is named', () => {
    // A black square that the mask keeps, on a red ground that it discards.
    const data = new Uint8ClampedArray(1200 * 900 * 4)
    const mask = { width: 1200, height: 900, data: new Uint8Array(1200 * 900) }
    for (let i = 0; i < 1200 * 900; i++) {
      const inside = Math.abs((i % 1200) - 600) < 200 && Math.abs(Math.floor(i / 1200) - 450) < 200
      data.set([inside ? 0 : 255, 0, 0, 255], i * 4)
      mask.data[i] = inside ? 255 : 0
    }
    const face = { box: { x: 450, y: 300, width: 300, height: 300 }, eyes: [{ x: 525, y: 375 }, { x: 675, y: 375 }], mouth: { x: 600, y: 525 }, score: 1 } as const
    const photo = {
      image: { width: 1200, height: 900, data },
      mask,
      faces: [face],
      crop: { x: 300, y: 150, width: 600, height: 600 },
      turn: { straighten: 5 } as Turn,
    }
    const small = turnedPhoto(photo, 250)
    expect([small.image.width, small.image.height, small.mask!.width, small.foreground!.width]).toEqual([512, 384, 512, 512])
    expect(small.crop).toEqual({ x: 128, y: 64, width: 256, height: 256 })
    expect(small.faces![0]!.box.width).toBeCloseTo(turnedPhoto(photo).faces![0]!.box.width * (512 / 1200))
    let kept = 0
    let reddest = 0
    for (let i = 0; i < 512 * 384; i++) {
      if (!small.foreground!.data[i * 4 + 3]) continue
      kept++
      reddest = Math.max(reddest, small.foreground!.data[i * 4]!)
    }
    expect(kept).toBeGreaterThan(20000)
    expect(reddest).toBe(0)
    // The whole photo is turned by now, and is no slower to draw from than a copy.
    expect(turnedPhoto(photo, 250).image).toBe(turnedPhoto(photo).image)
    expect(turnedPhoto(photo).image.width).toBe(1200)
    expect(turnedPhoto({ ...photo, turn: { rotate: 90 } }, 250).image.width).toBe(900)
  })

  it('bounds a straightened face by its four turned corners', () => {
    const face = { box: { x: 10, y: 20, width: 40, height: 10 }, eyes: [{ x: 20, y: 22 }, { x: 40, y: 22 }], mouth: { x: 30, y: 28 }, score: 1 } as const
    const image = { width: 100, height: 100, data: new Uint8ClampedArray(100 * 100 * 4) }
    const turn: Turn = { straighten: 30 }
    const { toTurned } = orientation(image, turn)
    const corners = [[10, 20], [50, 20], [10, 30], [50, 30]].map(([x, y]) => toTurned({ x: x!, y: y! }))
    const [{ box }] = turnedPhoto({ image, faces: [face], turn }).faces! as [typeof face]
    expect(box.x).toBeCloseTo(Math.min(...corners.map((each) => each.x)))
    expect(box.y).toBeCloseTo(Math.min(...corners.map((each) => each.y)))
    expect(box.x + box.width).toBeCloseTo(Math.max(...corners.map((each) => each.x)))
    expect(box.y + box.height).toBeCloseTo(Math.max(...corners.map((each) => each.y)))
  })

  it.each([{ straighten: NaN }, { rotate: 45 }])('refuses %o of a photo, as it does of its size', (turn) => {
    expect(() => turnedPhoto({ ...numbered(), turn: turn as Turn })).toThrow('turn.')
  })

  it('maps points both ways', () => {
    const turn: Turn = { rotate: 270, flipX: true, straighten: 20 }
    const { toTurned, toPhoto } = orientation(size, turn)
    const point = toPhoto(toTurned({ x: 1.25, y: 0.5 }))
    expect(point.x).toBeCloseTo(1.25)
    expect(point.y).toBeCloseTo(0.5)
  })

  it.each([-45, -10, 3, 45])('stays inside the photo when straightened by %d degrees', (straighten) => {
    for (const rotate of [0, 90] as const) {
      const { width, height, scale, toPhoto } = orientation({ width: 400, height: 300 }, { rotate, straighten })
      expect([width, height]).toEqual(rotate ? [300, 400] : [400, 300])
      expect(scale).toBeGreaterThan(1)
      const corners = [[0, 0], [width, 0], [0, height], [width, height]].map(([x, y]) => toPhoto({ x: x!, y: y! }))
      for (const { x, y } of corners) {
        expect(x).toBeGreaterThan(-1e-9)
        expect(x).toBeLessThan(400 + 1e-9)
        expect(y).toBeGreaterThan(-1e-9)
        expect(y).toBeLessThan(300 + 1e-9)
      }
      // No smaller than it has to be: a corner of the frame touches an edge of the photo.
      expect(Math.min(...corners.flatMap(({ x, y }) => [x, y, 400 - x, 300 - y]))).toBeCloseTo(0)
    }
  })

  it('turns clockwise for a positive angle', () => {
    const { toTurned } = orientation({ width: 100, height: 100 }, { straighten: 10 })
    expect(toTurned({ x: 80, y: 50 }).y).toBeGreaterThan(50)
  })

  it('draws a straightened photo and mask from the same places', () => {
    const data = new Uint8ClampedArray(100 * 100 * 4).fill(255)
    const mask = { width: 100, height: 100, data: new Uint8Array(100 * 100) }
    // A dot, white in the mask and black in the photo.
    for (let y = 18; y < 23; y++) {
      for (let x = 68; x < 73; x++) {
        data.set([0, 0, 0, 255], (y * 100 + x) * 4)
        mask.data[y * 100 + x] = 255
      }
    }
    const turn: Turn = { rotate: 90, straighten: -30 }
    const result = turnedPhoto({ image: { width: 100, height: 100, data }, mask, turn })
    const { x, y } = orientation({ width: 100, height: 100 }, turn).toTurned({ x: 70.5, y: 20.5 })
    const i = Math.floor(y) * 100 + Math.floor(x)
    expect(result.mask!.data[i]).toBeGreaterThan(200)
    expect(result.image.data[i * 4]).toBeLessThan(55)
    for (let each = 0; each < 100 * 100; each++) {
      expect(Math.abs(result.image.data[each * 4]! - (255 - result.mask!.data[each]!))).toBeLessThanOrEqual(1)
    }
  })

  it('rotates what is seen a quarter further', () => {
    for (const turn of [{}, { rotate: 90, flipX: true }, { rotate: 270, flipY: true, straighten: 12 }] as Turn[]) {
      const before = orientation(size, turn)
      const after = orientation(size, turnedBy(turn, 90))
      const point = before.toTurned({ x: 0.5, y: 1.5 })
      const moved = after.toTurned({ x: 0.5, y: 1.5 })
      expect(moved.x).toBeCloseTo(before.height - point.y)
      expect(moved.y).toBeCloseTo(point.x)
    }
  })

  it.each([
    [{ rotate: 45 }, 'rotate'],
    [{ straighten: 46 }, 'straighten'],
    [{ straighten: NaN }, 'straighten'],
  ])('refuses %o', (turn, field) => {
    expect(() => orientation(size, turn as Turn)).toThrow(field)
  })
})
