/** The part of the photo to draw: an aspect ratio, fitted, zoomed and moved. */
import { checkCrop, cropAround, framing, orientation, type Bitmap, type Rect, type Seen, type Turn } from '../../engine'
import type { Mask } from '../../masking/types'
import type { Face } from '../../portrait/types'

/** A locked shape, the photo's own, or `free`, whose sides are dragged one by one. */
export type FrameAspect = 'free' | 'original' | '1:1' | '4:5' | '5:4' | '3:4' | '4:3' | '3:2' | '2:3' | '16:9' | '9:16'

export interface Frame {
  aspect: FrameAspect
  crop: Rect
}

export const aspects: readonly { value: FrameAspect; label: string; short: string }[] = [
  { value: 'free', label: 'Free', short: 'Free' },
  { value: 'original', label: 'Original', short: 'Original' },
  { value: '1:1', label: 'Square, 1:1', short: '1:1' },
  { value: '4:5', label: 'Portrait, 4:5', short: '4:5' },
  { value: '5:4', label: 'Landscape, 5:4', short: '5:4' },
  { value: '3:4', label: 'Portrait, 3:4', short: '3:4' },
  { value: '4:3', label: 'Landscape, 4:3', short: '4:3' },
  { value: '2:3', label: 'Portrait, 2:3', short: '2:3' },
  { value: '3:2', label: 'Landscape, 3:2', short: '3:2' },
  { value: '9:16', label: 'Tall, 9:16', short: '9:16' },
  { value: '16:9', label: 'Wide, 16:9', short: '16:9' },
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

/** Width over height. A free crop keeps the one its `crop` has, or the photo's without one. */
function ratioOf(aspect: FrameAspect, photo: Size, crop: Size = photo): number {
  if (aspect === 'free') return crop.width / crop.height
  if (aspect === 'original') return photo.width / photo.height
  const [across, down] = aspect.split(':').map(Number)
  return across! / down!
}

/** The longest side the renderer draws a crop with: four times the photo's longest. */
const longest = (photo: Size) => 4 * Math.max(photo.width, photo.height)

/** How long the search for the subject holds up the page at a time, in ms. */
const slice = 8

/** Gives the page a turn before the first piece of work, and after every `slice` of it. */
function sharing() {
  let since = -Infinity
  return async () => {
    if (performance.now() - since < slice) return
    await new Promise((resume) => setTimeout(resume))
    since = performance.now()
  }
}

/**
 * What can be seen of the subject in the turned picture, read from the photo's own pixels: making
 * the turned picture of a large photo would hold up the page.
 */
async function seen(image: Bitmap, mask: Mask | undefined, turn: Turn | undefined): Promise<Seen & Size> {
  const share = sharing()
  const turned = orientation(image, turn)
  const { width, height } = turned
  // The turn is affine, so three points give it, without an object for every pixel looked at.
  const origin = turned.toPhoto({ x: 0.5, y: 0.5 })
  const right = turned.toPhoto({ x: 1.5, y: 0.5 })
  const down = turned.toPhoto({ x: 0.5, y: 1.5 })
  const [xx, xy, yx, yy] = [right.x - origin.x, right.y - origin.y, down.x - origin.x, down.y - origin.y]
  const shows = (x: number, y: number) => {
    const column = Math.min(image.width - 1, Math.max(0, Math.floor(origin.x + x * xx + y * yx)))
    const row = Math.min(image.height - 1, Math.max(0, Math.floor(origin.y + x * xy + y * yy)))
    const at = row * image.width + column
    return (image.data[at * 4 + 3]! * (mask ? mask.data[at]! : 255)) / 255 >= 24
  }
  const box = { left: width, top: height, right: 0, bottom: 0, hidden: false }
  const found = (x: number, y: number) => {
    if (!shows(x, y)) {
      box.hidden = true
      return false
    }
    box.left = Math.min(box.left, x)
    box.top = Math.min(box.top, y)
    box.right = Math.max(box.right, x + 1)
    box.bottom = Math.max(box.bottom, y + 1)
    return true
  }
  /** The first of a row, from the left or the right, short of `until`. */
  const scan = (y: number, from: 'left' | 'right', until: number) => {
    if (from === 'left') {
      for (let x = 0; x < until; x++) if (found(x, y)) return true
    } else {
      for (let x = width - 1; x >= until; x--) if (found(x, y)) return true
    }
    return false
  }
  // Every pixel outside the box may widen it, and none inside: the rows are read from their ends.
  for (let y = 0; y < height && box.bottom === 0; y++) {
    await share()
    scan(y, 'left', width)
  }
  for (let y = height - 1; y >= box.bottom; y--) {
    await share()
    if (scan(y, 'left', width)) break
  }
  for (let y = box.top; y < box.bottom; y++) {
    await share()
    scan(y, 'left', box.left)
    scan(y, 'right', box.right)
  }
  // A subject seen at every end of every row can still have holes, which alone make it a cutout.
  for (let y = 0; y < height && !box.hidden; y++) {
    await share()
    for (let x = 0; x < width && !box.hidden; x++) box.hidden = !shows(x, y)
  }
  return { ...box, width, height }
}

/**
 * The crop around the subject in the turned picture, or nothing where the cutout holds none or the
 * renderer would refuse it.
 */
export async function fitSubject(image: Bitmap, mask: Mask | undefined, aspect: FrameAspect, now?: Rect, turn?: Turn): Promise<Frame | undefined> {
  const subject = await seen(image, mask, turn)
  try {
    const crop = cropAround(subject, subject, ratioOf(aspect, subject, now))
    checkCrop(crop, subject)
    return { aspect, crop }
  } catch {
    return
  }
}

/** The largest crop of the shape inside the photo, which is what 100 percent zoom shows. */
export const inside = (photo: Size, aspect: FrameAspect, now?: Rect): Rect =>
  // Only the size of the photo counts here. An ImageData keeps it out of reach of a spread.
  framing({ width: photo.width, height: photo.height, data: new Uint8ClampedArray() }, ratioOf(aspect, photo, now), true)

/** Keeps a crop over the photo: inside it where it fits, around it where it does not. */
function held(crop: Rect, photo: Size): Rect {
  const hold = (at: number, size: number, limit: number) =>
    Math.max(Math.min(0, limit - size), Math.min(Math.max(0, limit - size), at))
  return { ...crop, x: hold(crop.x, crop.width, photo.width), y: hold(crop.y, crop.height, photo.height) }
}

/** A crop of this size around a center, over the photo, its shorter side no thinner than the renderer draws. */
function around(cx: number, cy: number, width: number, height: number, photo: Size): Rect {
  const scale = Math.max(1, 1 / Math.min(width, height))
  const [across, down] = [width * scale, height * scale]
  return held({ x: cx - across / 2, y: cy - down / 2, width: across, height: down }, photo)
}

/** A crop too large to draw, made smaller around the same center and in the same shape. */
export function bounded({ aspect, crop }: Frame, photo: Size): Frame {
  const scale = longest(photo) / Math.max(crop.width, crop.height)
  if (scale >= 1) return { aspect, crop }
  const [width, height] = [Math.max(1, crop.width * scale), Math.max(1, crop.height * scale)]
  return { aspect, crop: around(crop.x + crop.width / 2, crop.y + crop.height / 2, width, height, photo) }
}

export const zoomOf = ({ aspect, crop }: Frame, photo: Size): number =>
  Math.round((100 * inside(photo, aspect, crop).width) / crop.width)

/** The frame at another zoom in percent, around the same center. */
export function zoomed({ aspect, crop }: Frame, photo: Size, zoom: number): Frame {
  const whole = inside(photo, aspect, crop)
  const [width, height] = [(whole.width * 100) / zoom, (whole.height * 100) / zoom]
  return { aspect, crop: around(crop.x + crop.width / 2, crop.y + crop.height / 2, width, height, photo) }
}

export const moved = ({ aspect, crop }: Frame, photo: Size, dx: number, dy: number): Frame => ({
  aspect,
  crop: held({ ...crop, x: crop.x + dx, y: crop.y + dy }, photo),
})

export type Handle = 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'nw'

/** The smallest side a crop can be dragged to, in photo pixels. */
const smallest = 16

/**
 * An edge or a corner dragged by so many photo pixels. A free crop takes each side as dragged; a
 * locked one, and a free one asked to `keep` its shape, grows from the opposite side or corner.
 */
export function resized({ aspect, crop }: Frame, photo: Size, handle: Handle, dx: number, dy: number, keep = false): Frame {
  const largest = longest(photo)
  const across = handle.includes('w') ? -1 : handle.includes('e') ? 1 : 0
  const down = handle.includes('n') ? -1 : handle.includes('s') ? 1 : 0
  const held = (side: number) => Math.min(largest, Math.max(smallest, side))
  let width = held(crop.width + across * dx)
  let height = held(crop.height + down * dy)
  if (aspect !== 'free' || keep) {
    const [wider, higher] = [width / crop.width, height / crop.height]
    // At a corner the direction dragged further decides.
    const chosen = !down || (across && Math.abs(wider - 1) > Math.abs(higher - 1)) ? wider : higher
    const scale = Math.min(largest / Math.max(crop.width, crop.height), Math.max(chosen, smallest / Math.min(crop.width, crop.height)))
    width = crop.width * scale
    height = crop.height * scale
  }
  // The side that was not dragged stays; with neither of a pair dragged, the middle does.
  const at = (start: number, length: number, next: number, side: number) =>
    side < 0 ? start + length - next : side > 0 ? start : start + (length - next) / 2
  const x = at(crop.x, crop.width, width, across)
  const y = at(crop.y, crop.height, height, down)
  return { aspect, crop: { x, y, width, height } }
}

/** Another shape around the center in use. The original one is the whole photo again. */
export function reshaped(frame: Frame | undefined, photo: Size, aspect: FrameAspect): Frame | undefined {
  if (aspect === 'original') return undefined
  // Freeing the sides changes nothing yet.
  if (aspect === 'free') return { aspect, crop: frame?.crop ?? { x: 0, y: 0, width: photo.width, height: photo.height } }
  const { width, height } = inside(photo, aspect)
  const cx = frame ? frame.crop.x + frame.crop.width / 2 : photo.width / 2
  const cy = frame ? frame.crop.y + frame.crop.height / 2 : photo.height / 2
  return { aspect, crop: around(cx, cy, width, height, photo) }
}

/** Portrait turned to landscape and back, around the same center. A shape with no turned twin is freed. */
export function swapped({ aspect, crop }: Frame, photo: Size): Frame {
  const turned = aspect.includes(':') ? aspect.split(':').reverse().join(':') : 'free'
  // Turned inside the photo where it was inside, and no larger beyond it where it was not.
  const scale = Math.min(1, Math.max(photo.width, crop.width) / crop.height, Math.max(photo.height, crop.height) / crop.width)
  return {
    aspect: aspects.find((each) => each.value === turned)?.value ?? 'free',
    // A sliver turned inside a narrow photo would be thinner than the pixel the renderer needs.
    crop: around(crop.x + crop.width / 2, crop.y + crop.height / 2, Math.max(1, crop.height * scale), Math.max(1, crop.width * scale), photo),
  }
}

/** A head and shoulders around the largest face. */
export function fitFace(photo: Size, faces: readonly Face[], aspect: FrameAspect, now?: Rect): Frame {
  const { box } = faces.reduce((best, face) => (face.box.width > best.box.width ? face : best))
  const ratio = ratioOf(aspect, photo, now)
  let height = Math.max(box.height / 0.45, box.width / 0.6 / ratio)
  height *= Math.min(1, photo.height / height, photo.width / (height * ratio))
  const crop = around(box.x + box.width / 2, box.y + box.height / 2 + height * 0.05, height * ratio, height, photo)
  return { aspect, crop }
}
