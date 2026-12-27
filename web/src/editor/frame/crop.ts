/** The part of the photo to draw: an aspect ratio, fitted, zoomed and moved. */
import { framing, subjectCrop, type Aspect, type Bitmap, type Rect } from '../../engine'
import type { Mask } from '../../masking/types'
import type { Face } from '../../portrait/types'

export type FrameAspect = Exclude<Aspect, number>

export interface Frame {
  aspect: FrameAspect
  crop: Rect
}

export const aspects: readonly { value: FrameAspect; label: string }[] = [
  { value: 'original', label: 'Original' },
  { value: '1:1', label: 'Square, 1:1' },
  { value: '4:5', label: 'Portrait, 4:5' },
  { value: '9:16', label: 'Tall, 9:16' },
  { value: '3:2', label: 'Landscape, 3:2' },
  { value: '16:9', label: 'Wide, 16:9' },
]

interface Size {
  width: number
  height: number
}

/** The photo with the mask applied to its alpha. */
export function masked(image: Bitmap, mask: Mask | undefined): Bitmap {
  if (!mask) return image
  const data = new Uint8ClampedArray(image.data)
  for (let i = 0; i < mask.data.length; i++) data[i * 4 + 3] = (data[i * 4 + 3]! * mask.data[i]!) / 255
  return { width: image.width, height: image.height, data }
}

/** The crop around the subject, or nothing where the cutout holds none. */
export function fitSubject(image: Bitmap, mask: Mask | undefined, aspect: FrameAspect): Frame | undefined {
  const photo = masked(image, mask)
  try {
    return { aspect, crop: subjectCrop(photo, aspect) }
  } catch {
    return
  }
}

/** The largest crop of the aspect inside the photo, which is what 100 percent zoom shows. */
export const inside = (photo: Size, aspect: FrameAspect): Rect =>
  // Only the size of the photo counts here. An ImageData keeps it out of reach of a spread.
  framing({ width: photo.width, height: photo.height, data: new Uint8ClampedArray() }, aspect, true)

/** Keeps a crop over the photo: inside it where it fits, around it where it does not. */
function held(crop: Rect, photo: Size): Rect {
  const hold = (at: number, size: number, limit: number) =>
    Math.max(Math.min(0, limit - size), Math.min(Math.max(0, limit - size), at))
  return { ...crop, x: hold(crop.x, crop.width, photo.width), y: hold(crop.y, crop.height, photo.height) }
}

const around = (cx: number, cy: number, width: number, height: number, photo: Size) =>
  held({ x: cx - width / 2, y: cy - height / 2, width, height }, photo)

export const zoomOf = ({ aspect, crop }: Frame, photo: Size): number =>
  Math.round((100 * inside(photo, aspect).width) / crop.width)

/** The frame at another zoom in percent, around the same center. */
export function zoomed({ aspect, crop }: Frame, photo: Size, zoom: number): Frame {
  const whole = inside(photo, aspect)
  const [width, height] = [(whole.width * 100) / zoom, (whole.height * 100) / zoom]
  return { aspect, crop: around(crop.x + crop.width / 2, crop.y + crop.height / 2, width, height, photo) }
}

export const moved = ({ aspect, crop }: Frame, photo: Size, dx: number, dy: number): Frame => ({
  aspect,
  crop: held({ ...crop, x: crop.x + dx, y: crop.y + dy }, photo),
})

export type Corner = 'nw' | 'ne' | 'sw' | 'se'

/** The smallest side a crop can be dragged to, in photo pixels. */
const smallest = 16

/** A corner dragged by so many photo pixels, with the shape kept and the opposite corner staying. */
export function resized({ aspect, crop }: Frame, corner: Corner, dx: number, dy: number): Frame {
  const west = corner.endsWith('w')
  const north = corner.startsWith('n')
  const across = (crop.width + (west ? -dx : dx)) / crop.width
  const down = (crop.height + (north ? -dy : dy)) / crop.height
  // The direction dragged further decides.
  const chosen = Math.abs(across - 1) > Math.abs(down - 1) ? across : down
  const scale = Math.max(chosen, smallest / Math.min(crop.width, crop.height))
  const [width, height] = [crop.width * scale, crop.height * scale]
  const x = west ? crop.x + crop.width - width : crop.x
  const y = north ? crop.y + crop.height - height : crop.y
  return { aspect, crop: { x, y, width, height } }
}

/** Another aspect around the center in use. The original aspect is the whole photo again. */
export function reshaped(frame: Frame | undefined, photo: Size, aspect: FrameAspect): Frame | undefined {
  if (aspect === 'original') return undefined
  const { width, height } = inside(photo, aspect)
  const cx = frame ? frame.crop.x + frame.crop.width / 2 : photo.width / 2
  const cy = frame ? frame.crop.y + frame.crop.height / 2 : photo.height / 2
  return { aspect, crop: around(cx, cy, width, height, photo) }
}

/** A head and shoulders around the largest face. */
export function fitFace(photo: Size, faces: readonly Face[], aspect: FrameAspect): Frame {
  const { box } = faces.reduce((best, face) => (face.box.width > best.box.width ? face : best))
  const ratio = inside(photo, aspect).width / inside(photo, aspect).height
  let height = Math.max(box.height / 0.45, box.width / 0.6 / ratio)
  height *= Math.min(1, photo.height / height, photo.width / (height * ratio))
  const crop = around(box.x + box.width / 2, box.y + box.height / 2 + height * 0.05, height * ratio, height, photo)
  return { aspect, crop }
}
