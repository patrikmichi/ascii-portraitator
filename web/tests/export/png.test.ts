import { inflateSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { encodePng, exportSize, longestEdge } from '../../src/export'

/** The pixels of a PNG as `encodePng` writes it: RGBA, every row filtered by the one above. */
async function decode(blob: Blob) {
  const bytes = Buffer.from(await blob.arrayBuffer())
  const idat: Buffer[] = []
  let width = 0
  let height = 0
  for (let at = 8; at < bytes.length; at += 12 + bytes.readUInt32BE(at)) {
    const type = bytes.toString('latin1', at + 4, at + 8)
    const data = bytes.subarray(at + 8, at + 8 + bytes.readUInt32BE(at))
    if (type === 'IHDR') [width, height] = [data.readUInt32BE(0), data.readUInt32BE(4)]
    if (type === 'IDAT') idat.push(data)
  }
  const raw = inflateSync(Buffer.concat(idat))
  const pixels = new Uint8ClampedArray(width * height * 4)
  const stride = width * 4
  for (let y = 0; y < height; y++) {
    expect(raw[y * (stride + 1)]).toBe(2)
    for (let i = 0; i < stride; i++) {
      pixels[y * stride + i] = (raw[y * (stride + 1) + 1 + i]! + (y ? pixels[(y - 1) * stride + i]! : 0)) & 255
    }
  }
  return { width, height, data: pixels }
}

describe('encodePng', () => {
  it('keeps every byte, also the color of partly transparent pixels', async () => {
    const [width, height] = [37, 150]
    const data = new Uint8ClampedArray(width * height * 4)
    for (let i = 0; i < data.length; i++) data[i] = (i * 7919) % 256
    const decoded = await decode(await encodePng({ width, height, data }))
    expect([decoded.width, decoded.height]).toEqual([width, height])
    expect(Buffer.from(decoded.data).equals(Buffer.from(data))).toBe(true)
  })
})

describe('export sizes', () => {
  const photo = { image: { width: 3000, height: 4000, data: new Uint8ClampedArray() } }

  it('are 2000, 4096 and the crop, up to 8192', () => {
    expect(longestEdge('2k', photo)).toBe(2000)
    expect(longestEdge('4k', photo)).toBe(4096)
    expect(longestEdge('original', photo)).toBe(4000)
    expect(longestEdge('original', { ...photo, crop: { x: 0, y: 0, width: 9000, height: 12000 } })).toBe(8192)
    expect(exportSize('2k', photo)).toEqual({ width: 1500, height: 2000 })
  })
})

describe('the size of an export of a turned photo', () => {
  const image = { width: 6000, height: 4000, data: new Uint8ClampedArray(0) }

  it('is that of the turned picture, or of the crop in it', () => {
    expect(exportSize('original', { image, turn: { rotate: 90 } })).toEqual({ width: 4000, height: 6000 })
    expect(exportSize('2k', { image, turn: { rotate: 270 } })).toEqual({ width: 1333, height: 2000 })
    expect(exportSize('original', { image, turn: { rotate: 90 }, crop: { x: 0, y: 0, width: 300, height: 500 } })).toEqual({
      width: 300,
      height: 500,
    })
  })

  it('takes the original size of an uncropped photo from an image whose size is not its own field', () => {
    // Like ImageData, which a spread copies without its width and height.
    class Held {
      get width() {
        return 640
      }
      get height() {
        return 480
      }
    }
    const image = new Held() as ImageData
    expect(longestEdge('original', { image })).toBe(640)
    expect(exportSize('original', { image })).toEqual({ width: 640, height: 480 })
  })
})
