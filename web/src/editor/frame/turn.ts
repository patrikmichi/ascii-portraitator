/** Turning, mirroring and straightening the photo, which the crop and the brush follow. */
import { orientation, turnedBy, turnedPhoto, type Rect, type Turn } from '../../engine'
import type { EditorPhoto } from '../photo'
import { aspects, type Frame } from './crop'

interface Size {
  width: number
  height: number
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

const copies = new WeakMap<EditorPhoto, { key: string; photo: EditorPhoto }>()

/**
 * A photo set upright as `turn` has it, the same object for as long as the turn is the same, so
 * that what was drawn from it stays good.
 */
export function upright(photo: EditorPhoto, turn: Turn | undefined): EditorPhoto {
  if (!turn) return photo
  const key = JSON.stringify(turn)
  let copy = copies.get(photo)
  if (copy?.key !== key) {
    const { image, ...rest } = turnedPhoto({ ...photo, turn })
    const pixels = new ImageData(image.data as Uint8ClampedArray<ArrayBuffer>, image.width, image.height)
    copies.set(photo, (copy = { key, photo: { ...rest, image: pixels } }))
  }
  return copy.photo
}
