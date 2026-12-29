/** A photo set upright: its pixels, mask and faces go through the one transform of `orientation`. */
import type { Mask } from '../masking/types'
import type { Face } from '../portrait/types'
import type { Bitmap } from './bitmap'
import { fitSize, orientation, type Orientation, type Point, type Turn } from './geometry'
import { cutout, type Photo } from './renderer'
import { resample } from './sample'

/**
 * The pixels of the turned picture. Without straightening each one is a pixel of the photo; a
 * straightened one blends the four around its place, color counting by its alpha. With a mask
 * the alpha is what the two cover together: blended apart and then multiplied, they would cover
 * pixels that neither one of the four did.
 */
function turnedPixels<T extends Uint8ClampedArray | Uint8Array>(
  source: T,
  into: T,
  channels: 1 | 4,
  { width, height }: { width: number; height: number },
  turned: Orientation,
  straightened: boolean,
  mask?: Uint8Array,
): T {
  // The transform is affine, so three points give it for every pixel.
  const origin = turned.toPhoto({ x: 0.5, y: 0.5 })
  const right = turned.toPhoto({ x: 1.5, y: 0.5 })
  const below = turned.toPhoto({ x: 0.5, y: 1.5 })
  const column = (x: number) => Math.max(0, Math.min(width - 1, x))
  const row = (y: number) => Math.max(0, Math.min(height - 1, y))
  for (let y = 0, out = 0; y < turned.height; y++) {
    for (let x = 0; x < turned.width; x++, out += channels) {
      const px = origin.x + x * (right.x - origin.x) + y * (below.x - origin.x)
      const py = origin.y + x * (right.y - origin.y) + y * (below.y - origin.y)
      if (!straightened) {
        const at = (Math.floor(py) * width + Math.floor(px)) * channels
        for (let channel = 0; channel < channels; channel++) into[out + channel] = source[at + channel]!
        continue
      }
      const left = Math.floor(px - 0.5)
      const top = Math.floor(py - 0.5)
      const fx = px - 0.5 - left
      const fy = py - 0.5 - top
      const a = (row(top) * width + column(left)) * channels
      const b = (row(top) * width + column(left + 1)) * channels
      const c = (row(top + 1) * width + column(left)) * channels
      const d = (row(top + 1) * width + column(left + 1)) * channels
      const wa = (1 - fx) * (1 - fy)
      const wb = fx * (1 - fy)
      const wc = (1 - fx) * fy
      const wd = fx * fy
      if (channels === 1) {
        into[out] = Math.round(source[a]! * wa + source[b]! * wb + source[c]! * wc + source[d]! * wd)
        continue
      }
      let la = wa * source[a + 3]!
      let lb = wb * source[b + 3]!
      let lc = wc * source[c + 3]!
      let ld = wd * source[d + 3]!
      const alpha = la + lb + lc + ld
      let total = alpha
      let covered = alpha
      if (mask) {
        const ma = la * mask[a / 4]!
        const mb = lb * mask[b / 4]!
        const mc = lc * mask[c / 4]!
        const md = ld * mask[d / 4]!
        covered = (ma + mb + mc + md) / 255
        // Where the mask keeps none of the four, nothing of them shows and any color will do.
        if (covered > 0) {
          ;[la, lb, lc, ld] = [ma, mb, mc, md]
          total = ma + mb + mc + md
        }
      }
      for (let channel = 0; channel < 3; channel++) {
        into[out + channel] = total
          ? Math.round(
              (source[a + channel]! * la + source[b + channel]! * lb + source[c + channel]! * lc + source[d + channel]! * ld) / total,
            )
          : 0
      }
      into[out + 3] = Math.round(covered)
    }
  }
  return into
}

function turnedFace({ box, eyes, mouth, score }: Face, turned: Orientation): Face {
  // Whole numbers stay whole: the middle of a picture can leave a trace of rounding.
  const exact = (value: number) => Math.round(value * 1e6) / 1e6
  const move = (point: Point): Point => {
    const { x, y } = turned.toTurned(point)
    return { x: exact(x), y: exact(y) }
  }
  const corners = [0, 1].flatMap((across) =>
    [0, 1].map((down) => move({ x: box.x + across * box.width, y: box.y + down * box.height })),
  )
  const xs = corners.map((corner) => corner.x)
  const ys = corners.map((corner) => corner.y)
  const [x, y] = [Math.min(...xs), Math.min(...ys)]
  const [first, second] = [move(eyes[0]), move(eyes[1])]
  return {
    box: { x, y, width: exact(Math.max(...xs) - x), height: exact(Math.max(...ys) - y) },
    eyes: first.x <= second.x ? [first, second] : [second, first],
    mouth: move(mouth),
    score,
  }
}

/** The faces alone as a turn shows them, without making the turned picture. */
export function turnedFaces(faces: readonly Face[], photo: { width: number; height: number }, turn: Turn | undefined): Face[] {
  const turned = orientation(photo, turn)
  return faces.map((face) => turnedFace(face, turned))
}

/** The faces of a turned picture, back in the pixels of the photo it was made from. */
export function unturnedFaces(faces: readonly Face[], photo: { width: number; height: number }, turn: Turn): Face[] {
  const turned = orientation(photo, turn)
  return faces.map((face) => turnedFace(face, { ...turned, toTurned: turned.toPhoto }))
}

function turnedMask(image: Bitmap, mask: Mask, turned: Orientation, straightened: boolean): Mask {
  if (mask.width !== image.width || mask.height !== image.height || mask.data.length !== image.width * image.height) {
    throw new Error('The mask does not have the size of the photo.')
  }
  const { width, height } = turned
  return { width, height, data: turnedPixels(mask.data, new Uint8Array(width * height), 1, image, turned, straightened) }
}

/** The last turn made of each thing, so that a rendering with the same turn finds the same objects. */
const made = new WeakMap<object, { key: string; also?: object | undefined; result: unknown }>()

function once<S extends object, R>(source: S, key: string, make: (source: S) => R, also?: object): R {
  const last = made.get(source)
  if (last?.key === key && last.also === also) return last.result as R
  const result = make(source)
  made.set(source, { key, also, result })
  return result
}

/** The sizes copies are made in, so that a window resized a little keeps the one it has. */
const copyStep = 256

/** A copy of a masked photo and its cutout, or of a photo alone. */
interface Copy {
  mask: Mask | undefined
  image: Bitmap
  small?: Mask
  foreground?: Bitmap
}

/**
 * The last copies of a photo, by their size: the editor draws its preview, smaller while a control
 * is dragged, its thumbnails and a histogram.
 */
const copies = new WeakMap<Bitmap, Map<string, Copy>>()

function copy(photo: Photo, width: number, height: number): Copy {
  const { image, mask } = photo
  let sizes = copies.get(image)
  if (!sizes) copies.set(image, (sizes = new Map()))
  const size = `${width}×${height}`
  const last = sizes.get(size)
  if (last && last.mask === mask) return last
  const made: Copy = { mask, image: resample(image, width, height) }
  if (mask) {
    // Cut out before it is made smaller, so that no color of the ground gets into the subject's.
    made.foreground = resample(cutout({ image, mask }), width, height)
    const alpha = new Uint8ClampedArray(mask.data.length * 4)
    for (let i = 0; i < mask.data.length; i++) alpha[i * 4 + 3] = mask.data[i]!
    const { data } = resample({ width: image.width, height: image.height, data: alpha }, width, height)
    made.small = { width, height, data: Uint8Array.from({ length: width * height }, (_, i) => data[i * 4 + 3]!) }
  }
  sizes.delete(size)
  sizes.set(size, made)
  if (sizes.size > 4) sizes.delete(sizes.keys().next().value!)
  return made
}

/** The photo made smaller, so that its crop is about `longest` pixels, or itself when that saves little. */
function smaller(photo: Photo, turned: Orientation, longest: number): Photo {
  const { image, crop, faces } = photo
  const across = crop ?? turned
  const by = (Math.ceil(longest / copyStep) * copyStep) / Math.max(across.width, across.height)
  if (by > 0.75) return photo
  const { width, height } = fitSize(image, Math.max(1, Math.round(Math.max(image.width, image.height) * by)))
  const made = copy(photo, width, height)
  const point = ({ x, y }: Point): Point => ({ x: x * by, y: y * by })
  return {
    ...photo,
    image: made.image,
    ...(made.small && { mask: made.small, foreground: made.foreground! }),
    ...(crop && { crop: { x: crop.x * by, y: crop.y * by, width: crop.width * by, height: crop.height * by } }),
    ...(faces && {
      faces: once(faces, `by ${by}`, (all) =>
        all.map(({ box, eyes, mouth, score }) => ({
          box: { ...point(box), width: box.width * by, height: box.height * by },
          eyes: [point(eyes[0]), point(eyes[1])] as const,
          mouth: point(mouth),
          score,
        })),
      ),
    }),
  }
}

/**
 * The photo as its turn shows it, with the crop left as it is: it is given in the turned picture.
 * Without a turn it is the photo itself.
 *
 * Straightening blends every pixel, which takes long for a large photo. Given `longest`, a
 * straightened photo may come out smaller, its crop about that long, unless this very turn of
 * the whole photo is made already.
 */
export function turnedPhoto(photo: Photo, longest = Infinity): Photo {
  const { turn, ...given } = photo
  if (!turn) return given
  // Checked before the shortcut, so that a value that is no turn at all is refused like any other.
  const asked = orientation(given.image, turn)
  const { rotate = 0, flipX = false, flipY = false, straighten = 0 } = turn
  if (!rotate && !flipX && !flipY && !straighten) return given
  const keyOf = ({ width, height }: Bitmap) => JSON.stringify([rotate, flipX, flipY, straighten, width, height])
  const whole = !straighten || longest === Infinity || made.get(given.image)?.key === keyOf(given.image)
  const rest = whole ? given : smaller(given, asked, longest)
  const { image, mask, faces, foreground } = rest
  const turned = orientation(image, turn)
  const key = keyOf(image)
  const { width, height } = turned
  const pixels = (source: Bitmap, mask?: Uint8Array): Bitmap => {
    const into = new Uint8ClampedArray(width * height * 4)
    return { width, height, data: turnedPixels(source.data, into, 4, image, turned, straighten !== 0, mask) }
  }
  return {
    ...rest,
    image: once(image, key, () => pixels(image)),
    ...(mask && {
      mask: once(mask, key, () => turnedMask(image, mask, turned, straighten !== 0), image),
      // Without straightening every pixel is a pixel of the photo, and nothing is blended.
      // A smaller copy comes with its cutout.
      ...(straighten && {
        foreground: once(mask.data, key, () => (foreground ? pixels(foreground) : pixels(image, mask.data)), image),
      }),
    }),
    ...(faces && { faces: once(faces, key, (all) => all.map((face) => turnedFace(face, turned))) }),
  }
}
