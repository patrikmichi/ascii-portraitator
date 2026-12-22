/** Cutouts that need no model. */
import { importMask, screenMask, type ScreenOptions } from './mask'
import type { MaskProvider } from './types'

export function screenProvider(options?: ScreenOptions): MaskProvider {
  return {
    id: 'screen',
    label: 'Screen color',
    available: async () => true,
    async mask(image, signal) {
      signal.throwIfAborted()
      return screenMask(image, options)
    },
  }
}

export async function decodeImage(file: Blob): Promise<ImageData> {
  const bitmap = await createImageBitmap(file)
  const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')!
  context.drawImage(bitmap, 0, 0)
  bitmap.close()
  return context.getImageData(0, 0, context.canvas.width, context.canvas.height)
}

export function importedProvider(file: Blob): MaskProvider {
  return {
    id: 'imported',
    label: 'Imported mask',
    available: async () => true,
    async mask(image, signal) {
      const mask = importMask(image, await decodeImage(file))
      signal.throwIfAborted()
      return mask
    },
  }
}
