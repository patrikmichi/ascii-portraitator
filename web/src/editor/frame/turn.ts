/** Turning, mirroring and straightening the photo, which the crop and the brush follow. */
import { orientation, turnedBy, type Rect, type Turn } from '../../engine'
import type { EditorPhoto } from '../photo'
import { aspects, type Frame } from './crop'

interface Size {
  width: number
  height: number
}

/**
 * Draws the cropped part of the turned photo to a canvas, which it makes `width` pixels wide.
 * `source` holds the photo's pixels where a bitmap of them is kept.
 */
export function drawPhoto(target: HTMLCanvasElement, image: ImageData, crop: Rect, turn: Turn | undefined, width: number, source?: OffscreenCanvas): void {
  if (!source) {
    source = new OffscreenCanvas(image.width, image.height)
    source.getContext('2d')!.putImageData(image, 0, 0)
  }
  const scale = width / crop.width
  target.width = width
  target.height = Math.round(crop.height * scale)
  const context = target.getContext('2d')!
  context.setTransform(scale, 0, 0, scale, -crop.x * scale, -crop.y * scale)
  context.transform(...matrix(image, turn))
  context.drawImage(source, 0, 0)
}

/** The size of the turned picture, which crops are in. */
export function turnedSize(image: Size, turn?: Turn): Size {
  const { width, height } = orientation(image, turn)
  return { width, height }
}

/** A turn that changes something, or none. */
export function changing(turn: Turn): Turn | undefined {
  const { rotate, flipX, flipY, straighten } = turn
  if (!rotate && !flipX && !flipY && !straighten) return
  return { ...(rotate && { rotate }), ...(flipX && { flipX }), ...(flipY && { flipY }), ...(straighten && { straighten }) }
}

export interface Turned {
  turn: Turn | undefined
  frame: Frame | undefined
}

/** A quarter turn clockwise, or back with 270, the crop staying on the same part of the photo. */
export function rotated(image: Size, turn: Turn = {}, frame: Frame | undefined, by: 90 | 270): Turned {
  const next = changing(turnedBy(turn, by))
  if (!frame) return { turn: next, frame }
  const { width: across, height: down } = turnedSize(image, turn)
  const { x, y, width, height } = frame.crop
  const sideways = frame.aspect.split(':').reverse().join(':')
  return {
    turn: next,
    frame: {
      aspect: aspects.find(({ value }) => value === sideways)?.value ?? 'free',
      crop: { x: by === 90 ? down - y - height : y, y: by === 90 ? x : across - x - width, width: height, height: width },
    },
  }
}

/** Mirrors the picture as it is shown, left to right or top to bottom. */
export function mirrored(image: Size, turn: Turn = {}, frame: Frame | undefined, axis: 'x' | 'y'): Turned {
  const flip = axis === 'x' ? 'flipX' : 'flipY'
  // Seen in a mirror, a picture tilts the other way.
  const next = changing({ ...turn, [flip]: !turn[flip], straighten: -(turn.straighten ?? 0) })
  if (!frame) return { turn: next, frame }
  const size = turnedSize(image, turn)
  const { x, y, width, height } = frame.crop
  const crop: Rect =
    axis === 'x' ? { x: size.width - x - width, y, width, height } : { x, y: size.height - y - height, width, height }
  return { turn: next, frame: { aspect: frame.aspect, crop } }
}

/** The matrix that lays the photo's pixels into the turned picture, as a canvas and CSS take it. */
export function matrix(image: Size, turn?: Turn): [number, number, number, number, number, number] {
  const { toTurned } = orientation(image, turn)
  const origin = toTurned({ x: 0, y: 0 })
  const right = toTurned({ x: 1, y: 0 })
  const below = toTurned({ x: 0, y: 1 })
  return [right.x - origin.x, right.y - origin.y, below.x - origin.x, below.y - origin.y, origin.x, origin.y]
}

/** The pixels as `turn` has them, for where the photo is painted without the renderer. */
export function turnedPicture(image: ImageData, turn?: Turn): ImageData | ImageBitmap {
  if (!turn) return image
  const stored = new OffscreenCanvas(image.width, image.height)
  stored.getContext('2d')!.putImageData(image, 0, 0)
  const { width, height } = turnedSize(image, turn)
  const turned = new OffscreenCanvas(width, height)
  const context = turned.getContext('2d')!
  context.setTransform(...matrix(image, turn))
  context.drawImage(stored, 0, 0)
  return turned.transferToImageBitmap()
}

/** A brush stroke made on the turned picture, in the photo's own pixels. */
export function onPhoto(image: Size, turn: Turn | undefined, points: readonly number[], radius: number) {
  const { toPhoto, scale } = orientation(image, turn)
  return {
    radius: radius / scale,
    points: points.flatMap((_, i) => {
      if (i % 2) return []
      const { x, y } = toPhoto({ x: points[i]!, y: points[i + 1]! })
      return [x, y]
    }),
  }
}

const copies = new WeakMap<EditorPhoto, { key: string; photo: EditorPhoto & { turn: Turn } }>()

/**
 * A photo to be drawn as `turn` has it, the same object for as long as the turn is the same, so
 * that what was drawn from it stays good. It is turned where it is drawn, off the page's thread.
 */
export function upright(photo: EditorPhoto, turn: Turn | undefined): EditorPhoto {
  if (!turn) return photo
  const key = JSON.stringify(turn)
  let copy = copies.get(photo)
  if (copy?.key !== key) copies.set(photo, (copy = { key, photo: { ...photo, turn } }))
  return copy.photo
}
