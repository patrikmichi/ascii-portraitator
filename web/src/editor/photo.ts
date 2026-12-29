import { fitSize, maxSize, type Photo } from '../engine'
import type { Mask } from '../masking/types'
import { hasTransparency } from '../masking/mask'
import { detectFaces, type Quarter } from '../portrait'
import type { Face } from '../portrait/types'

/** A photo as the engine draws it. The renderer keeps work on these objects: replace them, never change them. */
export type EditorPhoto = Photo & { image: ImageData }

export interface LoadedPhoto {
  name: string
  photo: EditorPhoto
  /** A small copy, for the thumbnails. */
  small: EditorPhoto
  /** Whether the subject is cut out, by a mask or by the photo's own transparency. */
  cutout: boolean
  /** The built-in model's mask of the photo, where the app ships it. */
  ready?: Mask | undefined
  /** The mask a project was saved with. */
  saved?: Mask | undefined
  /** Whether faces are still being looked for. */
  seeking: boolean
  /** The quarter turns the photo was stood at when its faces were looked for. Left out: none. */
  facesAt?: Quarter
  /** The faces found with the photo as it is stored, which every turn is compared with. */
  storedFaces?: readonly Face[]
}

export const acceptedTypes = ['image/png', 'image/jpeg', 'image/webp']

const thumbnailEdge = 480

function pixels(source: CanvasImageSource, width: number, height: number): ImageData {
  const context = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })!
  context.imageSmoothingQuality = 'high'
  context.drawImage(source, 0, 0, width, height)
  return context.getImageData(0, 0, width, height)
}

export async function decodePhoto(blob: Blob, name: string): Promise<LoadedPhoto & { scaled: boolean }> {
  const bitmap = await createImageBitmap(blob)
  const scaled = Math.max(bitmap.width, bitmap.height) > maxSize
  const size = scaled ? fitSize(bitmap, maxSize) : bitmap
  const image = pixels(bitmap, size.width, size.height)
  const smaller = fitSize(image, Math.min(thumbnailEdge, Math.max(image.width, image.height)))
  const small = pixels(bitmap, smaller.width, smaller.height)
  bitmap.close()
  return { name, photo: { image }, small: { image: small }, cutout: hasTransparency(image), seeking: true, scaled }
}

/**
 * The photo with its faces, looked for with it stood `quarter` turns. Without them it is returned
 * as it is: rendering needs none.
 */
export async function withFaces<T extends LoadedPhoto>(loaded: T, signal: AbortSignal, quarter: Quarter = 0): Promise<T> {
  const { photo, small } = loaded
  try {
    const faces = await detectFaces(photo.image, signal, { rotate: quarter }, loaded.storedFaces)
    const scale = small.image.width / photo.image.width
    const at = ({ x, y }: { x: number; y: number }) => ({ x: x * scale, y: y * scale })
    const smaller = faces.map(({ box, eyes: [left, right], mouth, score }) => ({
      box: { ...at(box), width: box.width * scale, height: box.height * scale },
      eyes: [at(left), at(right)] as const,
      mouth: at(mouth),
      score,
    }))
    return {
      ...loaded,
      photo: { ...photo, faces },
      small: { ...small, faces: smaller },
      seeking: false,
      facesAt: quarter,
      ...(!quarter && { storedFaces: faces }),
    }
  } catch (error) {
    signal.throwIfAborted()
    console.warn('Faces could not be looked for', error)
    // Noted also where they could not be looked for, so that it is not asked over and over.
    return { ...loaded, seeking: false, facesAt: quarter }
  }
}
