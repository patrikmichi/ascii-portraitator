import { fitSize, isGraph, isMerged, maxSize, orientation, type Picturable, type Bitmap, type Photo, type Renderer } from '../engine'

const crcTable = Uint32Array.from({ length: 256 }, (_, n) => {
  let value = n
  for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1
  return value >>> 0
})

function chunk(type: string, data: Uint8Array): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(12 + data.length)
  const view = new DataView(out.buffer)
  view.setUint32(0, data.length)
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i)
  out.set(data, 8)
  let crc = 0xffffffff
  for (let i = 4; i < 8 + data.length; i++) crc = crcTable[(crc ^ out[i]!) & 255]! ^ (crc >>> 8)
  view.setUint32(8 + data.length, (crc ^ 0xffffffff) >>> 0)
  return out
}

/** Rows compressed at a time, so that a large image is never held twice. */
const band = 64

/**
 * A PNG with the pixels exactly as given, straight alpha. A canvas would premultiply them and
 * lose color where they are partly transparent.
 */
export async function encodePng({ width, height, data }: Bitmap): Promise<Blob> {
  const stride = width * 4
  let row = 0
  // Each row is stored as its difference from the one above.
  const filtered = new ReadableStream<Uint8Array<ArrayBuffer>>({
    pull(controller) {
      const rows = Math.min(band, height - row)
      const out = new Uint8Array(rows * (stride + 1))
      for (let y = 0; y < rows; y++, row++) {
        const at = y * (stride + 1)
        out[at] = 2
        const start = row * stride
        for (let i = 0; i < stride; i++) out[at + 1 + i] = data[start + i]! - (row ? data[start + i - stride]! : 0)
      }
      controller.enqueue(out)
      if (row === height) controller.close()
    },
  })

  const header = new Uint8Array(13)
  const view = new DataView(header.buffer)
  view.setUint32(0, width)
  view.setUint32(4, height)
  header.set([8, 6, 0, 0, 0], 8)
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header)]
  const compressed = filtered.pipeThrough(new CompressionStream('deflate')).getReader()
  for (let next = await compressed.read(); !next.done; next = await compressed.read()) {
    parts.push(chunk('IDAT', next.value))
  }
  parts.push(chunk('IEND', new Uint8Array()))
  return new Blob(parts, { type: 'image/png' })
}

export type PngSize = '2k' | '4k' | 'original'

/** Longest edge of an export. The original size is that of the crop, up to the largest an image can be. */
export function longestEdge(size: PngSize, photo: Photo): number {
  if (size === '2k') return 2000
  if (size === '4k') return 4096
  const { width, height } = photo.crop ?? orientation(photo.image, photo.turn)
  return Math.min(maxSize, Math.round(Math.max(width, height)))
}

export interface PngOptions {
  size: PngSize
  /** Leaves out the backdrop, whatever the recipe says. */
  transparent?: boolean
}

export async function renderPng(
  renderer: Renderer,
  photo: Photo,
  recipe: Picturable,
  { size, transparent }: PngOptions,
): Promise<{ blob: Blob; width: number; height: number }> {
  const look = transparent && !isMerged(recipe) && !isGraph(recipe) ? { ...recipe, backdrop: 'transparent' as const } : recipe
  const { image } = await renderer.render(photo, look, { size: longestEdge(size, photo) })
  return { blob: await encodePng(image), width: image.width, height: image.height }
}

/** The size in pixels of an export, before it is drawn. */
export function exportSize(size: PngSize, photo: Photo): { width: number; height: number } {
  const crop = photo.crop ?? orientation(photo.image, photo.turn)
  return fitSize(crop, longestEdge(size, photo))
}
