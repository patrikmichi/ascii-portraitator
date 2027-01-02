/** A file that states a size too large to hold is refused before any of it is decoded. */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { decodePhoto } from '../../src/editor/photo'
import { decodePixels } from '../../src/editor/project/file'
import { decodeImage } from '../../src/masking/decode'

/** The signature and the header chunk of a PNG, with no pixels behind them. */
function png(width: number, height: number): Blob {
  const bytes = new Uint8Array(33)
  const view = new DataView(bytes.buffer)
  view.setUint32(0, 0x89504e47)
  view.setUint32(4, 0x0d0a1a0a)
  view.setUint32(8, 13)
  view.setUint32(12, 0x49484452)
  view.setUint32(16, width)
  view.setUint32(20, height)
  return new Blob([bytes], { type: 'image/png' })
}

const decode = vi.fn(() => Promise.reject(new Error('decoded')))
const posted = vi.fn()
const worker: { onmessage?: (event: { data: Blob }) => Promise<void>; postMessage: typeof posted } = { postMessage: posted }

beforeEach(() => {
  vi.stubGlobal('createImageBitmap', decode)
  vi.stubGlobal('self', worker)
})
afterEach(() => {
  vi.unstubAllGlobals()
  decode.mockClear()
  posted.mockClear()
})

const inWorker = async (file: Blob) => {
  await import('../../src/editor/background/picture.worker')
  await worker.onmessage!({ data: file })
  throw new Error(posted.mock.calls.at(-1)![0].error)
}

describe.each([
  ['a photo', (file: Blob) => decodePhoto(file, 'a.png')],
  ['a background or a picture of a node', inWorker],
  ['a mask', decodeImage],
  ['a photo or mask of a project', decodePixels],
])('%s', (_, open) => {
  test.each([
    ['30000 pixels square', png(30_000, 30_000)],
    ['of no size that can be read', new Blob(['GIF89a'], { type: 'image/png' })],
  ])('is refused when %s, and not decoded', async (_, file) => {
    await expect(open(file)).rejects.toThrow(/too large|cannot be read/)
    expect(decode).not.toHaveBeenCalled()
  })

  test('is decoded at the size of a phone with 200 megapixels', async () => {
    await expect(open(png(16_320, 12_240))).rejects.toThrow('decoded')
    expect(decode).toHaveBeenCalledOnce()
  })
})

test('reads the size of a JPEG with stray bytes before its frame header, as a decoder does', async () => {
  const bytes = [0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0x12, 0x34, 0xff, 0xd0, 0xff, 0xc0, 0, 17, 8, 0x75, 0x30, 0x75, 0x30, 3]
  await expect(decodeImage(new Blob([new Uint8Array(bytes)], { type: 'image/jpeg' }))).rejects.toThrow('too large')
  expect(decode).not.toHaveBeenCalled()
})
