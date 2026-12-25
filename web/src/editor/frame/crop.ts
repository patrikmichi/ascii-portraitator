/** The part of the photo to draw: an aspect ratio, fitted, zoomed and moved. */
import { framing, type Aspect, type Bitmap, type Rect } from '../../engine'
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

/**
 * The crop around everything visible at a ratio, which `padding` widens by that share of each
 * side. The command line and the MCP server frame their portraits by the same rule.
 */
export function subjectCrop({ data, width, height }: Bitmap, aspect: Aspect, padding = 0.045): Rect {
  let [left, top, right, bottom] = [width, height, 0, 0]
  for (let i = 0; i < width * height; i++) {
    if (data[i * 4 + 3]! < 24) continue
    const x = i % width
    const y = Math.floor(i / width)
    left = Math.min(left, x)
    top = Math.min(top, y)
    right = Math.max(right, x + 1)
    bottom = Math.max(bottom, y + 1)
  }
  if (right <= left || bottom <= top) throw new Error('Foreground mask is empty.')
  const [across, down] = String(aspect).split(':').map(Number)
  const ratio = aspect === 'original' ? width / height : across! / (down ?? 1)
  const inner = Math.max(right - left, (bottom - top) * ratio)
  const w = inner + 2 * Math.round((inner * padding) / (1 - 2 * padding))
  const h = w / ratio
  return { x: (left + right - w) / 2, y: (top + bottom - h) / 2, width: w, height: h }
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
