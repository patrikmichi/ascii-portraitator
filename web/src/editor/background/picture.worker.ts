/** Decodes a background picture, whose pixels take too long to read on the page's thread. */
import { boundedBitmap, PictureError } from '../../bitmap'
import { fitSize } from '../../engine'
import { meanLuminance } from './contrast'

/** Enough for a 4K export, and small enough for a project file to hold beside the photo. */
const longest = 4096
/** The longest edge of the copy its brightness is read from. */
const judged = 64

self.onmessage = async ({ data: file }: MessageEvent<Blob>) => {
  try {
    const bitmap = await boundedBitmap(file)
    const draw = (edge: number) => {
      const { width, height } = fitSize(bitmap, Math.min(edge, Math.max(bitmap.width, bitmap.height)))
      const context = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })!
      context.imageSmoothingQuality = 'high'
      context.drawImage(bitmap, 0, 0, width, height)
      return context.getImageData(0, 0, width, height)
    }
    const { width, height, data } = draw(longest)
    const tone = meanLuminance(draw(judged))
    bitmap.close()
    self.postMessage({ width, height, data: data.buffer, tone }, { transfer: [data.buffer] })
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : String(error), refused: error instanceof PictureError })
  }
}
