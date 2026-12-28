/** A photo set upright: its pixels, mask and faces go through the one transform of `orientation`. */
import type { Mask } from '../masking/types'
import type { Face } from '../portrait/types'
import type { Bitmap } from './bitmap'
import { orientation, type Orientation, type Point } from './geometry'
import type { Photo } from './renderer'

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

/**
 * The photo as its turn shows it, with the crop left as it is: it is given in the turned picture.
 * Without a turn it is the photo itself.
 */
export function turnedPhoto(photo: Photo): Photo {
  const { turn, ...rest } = photo
  if (!turn) return rest
  const { image, mask, faces } = rest
  // Checked before the shortcut, so that a value that is no turn at all is refused like any other.
  const turned = orientation(image, turn)
  const { rotate = 0, flipX = false, flipY = false, straighten = 0 } = turn
  if (!rotate && !flipX && !flipY && !straighten) return rest
  const key = JSON.stringify([rotate, flipX, flipY, straighten, image.width, image.height])
  const { width, height } = turned
  const pixels = (mask?: Uint8Array): Bitmap => {
    const into = new Uint8ClampedArray(width * height * 4)
    return { width, height, data: turnedPixels(image.data, into, 4, image, turned, straighten !== 0, mask) }
  }
  return {
    ...rest,
    image: once(image, key, () => pixels()),
    ...(mask && {
      mask: once(mask, key, () => turnedMask(image, mask, turned, straighten !== 0), image),
      // Without straightening every pixel is a pixel of the photo, and nothing is blended.
      ...(straighten && { foreground: once(mask.data, key, () => pixels(mask.data), image) }),
    }),
    ...(faces && { faces: once(faces, key, (all) => all.map((face) => turnedFace(face, turned))) }),
  }
}
