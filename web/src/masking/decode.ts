import { boundedBitmap } from '../bitmap'

export async function decodeImage(file: Blob): Promise<ImageData> {
  const bitmap = await boundedBitmap(file)
  const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')!
  context.drawImage(bitmap, 0, 0)
  bitmap.close()
  return context.getImageData(0, 0, context.canvas.width, context.canvas.height)
}
