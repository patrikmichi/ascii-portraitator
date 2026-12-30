import { GIFEncoder, applyPalette, quantize } from 'gifenc'
import type { Job } from '.'
import { context2d, painter, takeFrame } from './frames'

/** Frames the one palette of the file is made from. */
const samples = 16

/** A pixel less opaque than this is left out, one at least as opaque is drawn solid. */
const solid = 128

export async function encodeGif(job: Job): Promise<Blob> {
  const { width, height, fps, count } = job
  const context = context2d(width, height, { willReadFrequently: true })
  const paint = painter(context, width, height)
  const pixels = async (index: number) => {
    await paint(await takeFrame(job, index))
    return context.getImageData(0, 0, width, height).data
  }

  const taken = Math.min(samples, count)
  const seen = new Uint32Array(taken * width * height)
  let kept = 0
  for (let sample = 0; sample < taken; sample++) {
    const data = await pixels(Math.floor((sample * count) / taken))
    for (const pixel of new Uint32Array(data.buffer)) if (pixel >>> 24 >= solid) seen[kept++] = pixel
  }
  // One entry of the 256 stands for transparency.
  const colors = kept ? quantize(new Uint8Array(seen.slice(0, kept).buffer), 255) : [[0, 0, 0]]
  const transparentIndex = colors.length
  const palette = [...colors, [0, 0, 0]]

  const gif = GIFEncoder()
  /** Frame times are whole hundredths of a second, rounded so that they do not drift. */
  const start = (index: number) => Math.round((index * 100) / fps)
  for (let index = 0; index < count; index++) {
    const data = await pixels(index)
    const indexed = applyPalette(data, colors)
    for (let i = 0; i < indexed.length; i++) if (data[i * 4 + 3]! < solid) indexed[i] = transparentIndex
    gif.writeFrame(indexed, width, height, {
      // A palette on a later frame would be a second one.
      palette: index ? undefined : palette,
      delay: (start(index + 1) - start(index)) * 10,
      transparent: true,
      transparentIndex,
    })
    job.progress?.(index + 1)
  }
  job.signal?.throwIfAborted()
  gif.finish()
  return new Blob([gif.bytes()], { type: 'image/gif' })
}
