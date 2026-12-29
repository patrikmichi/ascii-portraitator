import { afterEach, expect, it, vi } from 'vitest'
import { cutout, subjectCrop, turnedPhoto } from '../../src/engine'
import { preparePhoto } from '../../src/headless/photo'

const [width, height] = [120, 80]
const image = { width, height, data: new Uint8ClampedArray(width * height * 4).fill(255) }
const mask = { width, height, data: new Uint8Array(width * height) }

vi.mock('../../src/masking/decode', () => ({ decodeImage: () => Promise.resolve(image) }))
vi.mock('../../src/masking', () => ({ importedProvider: () => ({ mask: () => Promise.resolve(mask) }) }))

afterEach(() => vi.unstubAllGlobals())

it('frames a straightened subject by what its transparency and its mask cover together', async () => {
  vi.stubGlobal('fetch', () => Promise.resolve(new Response('')))
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x
      const subject = x >= 40 && x < 60 && y >= 30 && y < 50
      // Far from it, the photo is solid in every other column, and the mask in the ones between.
      const apart = x >= 80 && x < 110
      image.data[i * 4 + 3] = subject || (apart && x % 2 === 0) ? 255 : 0
      mask.data[i] = subject || (apart && x % 2 === 1) ? 255 : 0
    }
  }
  const turn = { straighten: 7 }
  const { crop } = await preparePhoto('photo', { mask: 'mask', aspect: '1:1', turn })
  expect(crop).toEqual(subjectCrop(cutout(turnedPhoto({ image, mask, turn })), '1:1'))
  // The subject alone, with room around it.
  expect(crop!.width).toBeLessThan(40)
})
