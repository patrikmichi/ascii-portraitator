/** The user's own background picture. */
import { fitSize } from '../../engine'
import { acceptedTypes } from '../photo'

/** Enough for a 4K export, and small enough for a project file to hold beside the photo. */
const longest = 4096

export async function decodePicture(file: Blob): Promise<ImageData> {
  if (!acceptedTypes.includes(file.type)) throw new Error('Choose a PNG, JPEG or WebP.')
  const bitmap = await createImageBitmap(file)
  const { width, height } = fitSize(bitmap, Math.min(longest, Math.max(bitmap.width, bitmap.height)))
  const context = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })!
  context.imageSmoothingQuality = 'high'
  context.drawImage(bitmap, 0, 0, width, height)
  bitmap.close()
  return context.getImageData(0, 0, width, height)
}
