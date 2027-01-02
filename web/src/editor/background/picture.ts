/** The user's own background picture. */
import { PictureError } from '../../bitmap'
import { acceptedTypes } from '../photo'

/**
 * A picture as its file, which is small beside its pixels: the history holds this, and only the
 * picture in use is decoded.
 */
export interface Picture {
  readonly file: Blob
  /** How bright it is on the whole, 0 to 1. */
  readonly tone: number | undefined
  /** Its width over its height. */
  readonly shape: number
}

const sources = new WeakMap<object, Picture>()

/** The picture that pixels were decoded from, or the picture itself where its file could not be opened. */
export const pictureOf = (held: object): Picture | undefined => sources.get(held) ?? ('file' in held ? (held as Picture) : undefined)

/** A file that could not be opened, held as it is so that it is never lost. */
export const unopened = (file: Blob): Picture => ({ file, tone: undefined, shape: 1 })

type Decoded = { width: number; height: number; data: ArrayBuffer; tone: number | undefined } | { error: string; refused?: boolean }

/**
 * The pixels of a file, or of a picture that was decoded before, given as `of`. Aborting `signal`
 * ends the work on them.
 */
export async function decodePicture(file: Blob, of?: Picture, signal?: AbortSignal): Promise<ImageData> {
  if (!acceptedTypes.includes(file.type)) throw new Error('Choose a PNG, JPEG or WebP.')
  const worker = new Worker(new URL('./picture.worker.ts', import.meta.url), { type: 'module' })
  try {
    const decoded = await new Promise<Decoded>((resolve, reject) => {
      worker.onmessage = ({ data }: MessageEvent<Decoded>) => resolve(data)
      worker.onerror = (event) => reject(new Error(event.message || 'The picture could not be decoded.'))
      signal?.addEventListener('abort', () => reject(signal.reason))
      worker.postMessage(file)
    })
    if ('error' in decoded) throw decoded.refused ? new PictureError(decoded.error) : new Error(decoded.error)
    const pixels = new ImageData(new Uint8ClampedArray(decoded.data), decoded.width, decoded.height)
    // Its own copy of the bytes: the file on disk may change or go.
    sources.set(pixels, of ?? { file: new Blob([await file.arrayBuffer()], { type: file.type }), tone: decoded.tone, shape: decoded.width / decoded.height })
    return pixels
  } finally {
    worker.terminate()
  }
}
