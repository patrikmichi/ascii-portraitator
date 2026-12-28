/** The user's own background picture. */
import { acceptedTypes } from '../photo'

const tones = new WeakMap<object, number>()

/** How bright a decoded picture is on the whole, 0 to 1, as read when it was decoded. */
export const toneOf = (picture: object): number | undefined => tones.get(picture)

type Decoded = { width: number; height: number; data: ArrayBuffer; tone: number | undefined } | { error: string }

export async function decodePicture(file: Blob): Promise<ImageData> {
  if (!acceptedTypes.includes(file.type)) throw new Error('Choose a PNG, JPEG or WebP.')
  const worker = new Worker(new URL('./picture.worker.ts', import.meta.url), { type: 'module' })
  try {
    const decoded = await new Promise<Decoded>((resolve, reject) => {
      worker.onmessage = ({ data }: MessageEvent<Decoded>) => resolve(data)
      worker.onerror = (event) => reject(new Error(event.message || 'The picture could not be decoded.'))
      worker.postMessage(file)
    })
    if ('error' in decoded) throw new Error(decoded.error)
    const picture = new ImageData(new Uint8ClampedArray(decoded.data), decoded.width, decoded.height)
    if (decoded.tone !== undefined) tones.set(picture, decoded.tone)
    return picture
  } finally {
    worker.terminate()
  }
}
