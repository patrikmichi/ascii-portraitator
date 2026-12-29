import { describe, expect, it } from 'vitest'
import { resample, resampleValues } from '../../src/engine'
import { latest } from '../../src/masking/latest'
import { handed, hasTransparency, importMask, mainSubject, matteSize, refine, screenMask } from '../../src/masking/mask'

type Color = [number, number, number, number?]

function picture(width: number, height: number, color: (x: number, y: number) => Color) {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b, a = 255] = color(x, y)
      data.set([r, g, b, a], (y * width + x) * 4)
    }
  }
  return { width, height, data }
}

const within = (x: number, y: number, left: number, top: number, size: number) =>
  x >= left && x < left + size && y >= top && y < top + size

describe('existing transparency', () => {
  it('is found only where the photo lets something through', () => {
    expect(hasTransparency(picture(4, 4, () => [0, 0, 0]))).toBe(false)
    expect(hasTransparency(picture(4, 4, (x) => [0, 0, 0, x ? 255 : 0]))).toBe(true)
  })
})

describe('a mask handed to the page', () => {
  const blank = (width: number, height: number, value = 0) => ({ width, height, data: new Uint8Array(width * height).fill(value) })

  it('comes with a copy at the size of the small photo, with its subject', () => {
    const mask = blank(960, 640)
    for (let y = 0; y < 640; y++) mask.data.fill(255, y * 960, y * 960 + 480)
    const { small, data } = handed(mask)
    expect(data).toBe(mask.data)
    expect([small.width, small.height, small.data.length]).toEqual([480, 320, 480 * 320])
    expect([small.data[0], small.data[479]]).toEqual([255, 0])
    expect(handed(blank(40, 20)).small).toMatchObject({ width: 40, height: 20 })
  })

  it('says when too little of it is marked to be a subject', () => {
    expect(handed(blank(40, 20)).empty).toBe(true)
    expect(handed(blank(40, 20, 255)).empty).toBe(false)
  })

  it('averages the area each pixel covers, as a picture is resized', () => {
    const [width, height] = [37, 23]
    const data = Uint8Array.from({ length: width * height }, (_, i) => (i * 7919) % 256)
    const gray = new Uint8ClampedArray(width * height * 4).fill(255)
    for (let i = 0; i < data.length; i++) gray[i * 4] = data[i]!
    for (const [across, down] of [[10, 7], [37, 23], [50, 31]] as const) {
      const picture = resample({ width, height, data: gray }, across, down).data
      expect(resampleValues({ width, height, data }, across, down)).toEqual(Uint8Array.from({ length: across * down }, (_, i) => picture[i * 4]!))
    }
  })
})

describe('imported masks', () => {
  const photo = picture(3, 1, () => [0, 0, 0])

  it('reads brightness, with transparent as background', () => {
    const mask = picture(3, 1, (x) => (x === 0 ? [255, 255, 255] : x === 1 ? [128, 128, 128] : [255, 255, 255, 0]))
    expect([...importMask(photo, mask).data]).toEqual([255, 128, 0])
  })

  it('must have the size of the photo', () => {
    expect(() => importMask(photo, picture(2, 1, () => [0, 0, 0]))).toThrow('same dimensions')
  })
})

describe('screen color', () => {
  // A green backdrop, darker to one side, with a red square and a green patch inside it.
  const photo = picture(60, 60, (x, y) => {
    if (within(x, y, 26, 26, 8)) return [20, 200, 40]
    if (within(x, y, 15, 15, 30)) return [200, 40, 40]
    return [20, 200 - x, 40]
  })
  const at = (mask: { data: Uint8Array }, x: number, y: number) => mask.data[y * 60 + x]

  it('takes the color from the border and keeps what the backdrop does not reach', () => {
    const mask = screenMask(photo)
    expect([at(mask, 0, 0), at(mask, 59, 59), at(mask, 16, 16), at(mask, 30, 30)]).toEqual([0, 0, 255, 255])
  })

  it('takes a given color', () => {
    const mask = screenMask(photo, { color: [20, 170, 40] })
    expect([at(mask, 1, 1), at(mask, 16, 16)]).toEqual([0, 255])
  })

  it('leaves a soft rim where colors are close to the backdrop', () => {
    const rim = screenMask(
      picture(60, 60, (x, y) => (within(x, y, 15, 15, 30) ? [200, 40, 40] : x === 14 ? [65, 200, 40] : [20, 200, 40])),
      { color: [20, 200, 40] },
    )
    expect(at(rim, 14, 30)).toBeGreaterThan(0)
    expect(at(rim, 14, 30)).toBeLessThan(255)
  })

  it('refuses a busy backdrop and a key that removes everything', () => {
    expect(() => screenMask(picture(60, 60, (x, y) => [(x * 37) % 256, (y * 91) % 256, 0]))).toThrow('not a flat screen')
    expect(() => screenMask(picture(20, 20, () => [0, 255, 0]))).toThrow('removed the whole image')
  })
})

describe('main subject', () => {
  it('keeps the largest subject with a narrow fringe', () => {
    const data = new Uint8Array(40 * 20)
    for (let y = 0; y < 20; y++) {
      for (let x = 0; x < 40; x++) {
        if (within(x, y, 4, 4, 10)) data[y * 40 + x] = 230
        if (within(x, y, 30, 4, 4)) data[y * 40 + x] = 230
        if (x === 15 && y === 8) data[y * 40 + x] = 60
        if (x === 20 && y === 8) data[y * 40 + x] = 60
      }
    }
    const result = mainSubject({ width: 40, height: 20, data }).data
    expect([result[8 * 40 + 8], result[8 * 40 + 15], result[8 * 40 + 20], result[5 * 40 + 31]]).toEqual([230, 60, 0, 0])
  })
})

describe('the fringe of the main subject', () => {
  it('takes no solid pixel of another subject near it', () => {
    const data = new Uint8Array([255, 255, 0, 255, 0])
    expect([...mainSubject({ width: 5, height: 1, data }).data]).toEqual([255, 255, 0, 0, 0])
  })
})

describe('a soft matte', () => {
  it('keeps the faint pixels around the main subject, and not those of another', () => {
    const data = new Uint8Array(40)
    data.fill(255, 2, 12)
    data.fill(40, 12, 24)
    data.fill(200, 30, 34)
    data.fill(40, 24, 30)
    data.fill(40, 34, 38)
    const result = mainSubject({ width: 40, height: 1, data }, true).data
    expect([result[2], result[20], result[29], result[31], result[36]]).toEqual([255, 40, 0, 0, 0])
  })

  it('is only taken away from by the edge refinement', () => {
    const photo = picture(400, 80, (x) => (x < 210 ? [230, 230, 230] : [20, 20, 20]))
    const data = new Uint8Array(100 * 20)
    for (let i = 0; i < data.length; i++) data[i] = i % 100 < 50 ? 255 : 0
    const matte = refine({ width: 100, height: 20, data }, photo, true).data
    const row = (x: number) => matte[40 * 400 + x]!
    expect(row(20)).toBeGreaterThan(250)
    expect(row(215)).toBe(0)
  })
})

describe('the input size of a matting network', () => {
  it.each([
    [{ width: 330, height: 412 }, { width: 512, height: 640 }],
    [{ width: 4000, height: 2250 }, { width: 896, height: 512 }],
    [{ width: 3000, height: 3000 }, { width: 512, height: 512 }],
    [{ width: 8000, height: 1000 }, { width: 1024, height: 128 }],
    [{ width: 1, height: 500 }, { width: 32, height: 1024 }],
  ])('keeps the aspect of %o', (image, size) => {
    expect(matteSize(image, 512)).toEqual(size)
  })
})

describe('edge refinement', () => {
  it('moves a coarse edge onto the edge of the photo', () => {
    const photo = picture(400, 80, (x) => (x < 210 ? [230, 230, 230] : [20, 20, 20]))
    // The coarse mask ends 10 pixels early.
    const data = new Uint8Array(100 * 20)
    for (let i = 0; i < data.length; i++) data[i] = i % 100 < 50 ? 255 : 0
    const mask = refine({ width: 100, height: 20, data }, photo)
    expect([mask.width, mask.height]).toEqual([400, 80])
    const row = (x: number) => mask.data[40 * 400 + x]!
    expect(row(20)).toBeGreaterThan(250)
    expect(row(204)).toBeGreaterThan(row(215) + 80)
    expect(row(380)).toBeLessThan(5)
  })
})

describe('newest job', () => {
  it('aborts the job before it, even one that still returns', async () => {
    const run = latest<string>()
    let finish = (_: string) => {}
    let aborted: AbortSignal | undefined
    const first = run((signal) => {
      aborted = signal
      return new Promise((resolve) => (finish = resolve))
    })
    const second = run(async () => 'new')
    finish('old')
    expect(aborted?.aborted).toBe(true)
    await expect(first).rejects.toThrow('abort')
    await expect(second).resolves.toBe('new')
  })
})
