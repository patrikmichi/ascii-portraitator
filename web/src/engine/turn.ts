/** A photo set upright: its pixels, mask and faces go through the one transform of `orientation`. */
import type { Mask } from '../masking/types'
import type { Face } from '../portrait/types'
import type { Bitmap } from './bitmap'
import { orientation, type Orientation, type Point } from './geometry'
import type { Photo } from './renderer'

/**
 * The pixels of the turned picture. Without straightening each one is a pixel of the photo; a
 * straightened one blends the four around its place, color counting by its alpha.
 */
function turnedPixels<T extends Uint8ClampedArray | Uint8Array>(
  source: T,
  into: T,
  channels: 1 | 4,
  { width, height }: { width: number; height: number },
  turned: Orientation,
  straightened: boolean,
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
      const la = wa * source[a + 3]!
      const lb = wb * source[b + 3]!
      const lc = wc * source[c + 3]!
      const ld = wd * source[d + 3]!
      const alpha = la + lb + lc + ld
      for (let channel = 0; channel < 3; channel++) {
        into[out + channel] = alpha
          ? Math.round(
              (source[a + channel]! * la + source[b + channel]! * lb + source[c + channel]! * lc + source[d + channel]! * ld) / alpha,
            )
          : 0
      }
      into[out + 3] = Math.round(alpha)
    }
  }
  return into
}

function turnedFace({ box, eyes, mouth, score }: Face, turned: Orientation, quarter: boolean): Face {
  // Whole numbers stay whole: the middle of a picture can leave a trace of rounding.
  const exact = (value: number) => Math.round(value * 1e6) / 1e6
  const move = (point: Point): Point => {
    const { x, y } = turned.toTurned(point)
    return { x: exact(x), y: exact(y) }
  }
  const middle = move({ x: box.x + box.width / 2, y: box.y + box.height / 2 })
  const width = exact((quarter ? box.height : box.width) * turned.scale)
  const height = exact((quarter ? box.width : box.height) * turned.scale)
  const [first, second] = [move(eyes[0]), move(eyes[1])]
  return {
    box: { x: exact(middle.x - width / 2), y: exact(middle.y - height / 2), width, height },
    eyes: first.x <= second.x ? [first, second] : [second, first],
    mouth: move(mouth),
    score,
  }
}

/** The last turn made of each thing, so that a rendering with the same turn finds the same objects. */
const made = new WeakMap<object, { key: string; result: unknown }>()

function once<S extends object, R>(source: S, key: string, make: (source: S) => R): R {
  const last = made.get(source)
  if (last?.key === key) return last.result as R
  const result = make(source)
  made.set(source, { key, result })
  return result
}

/**
 * The photo as its turn shows it, with the crop left as it is: it is given in the turned picture.
 * Without a turn it is the photo itself.
 */
export function turnedPhoto(photo: Photo): Photo {
  const { turn, ...rest } = photo
  const { rotate = 0, flipX = false, flipY = false, straighten = 0 } = turn ?? {}
  if (!rotate && !flipX && !flipY && !straighten) return rest
  const { image, mask, faces } = rest
  const turned = orientation(image, turn)
  const key = JSON.stringify([rotate, flipX, flipY, straighten, image.width, image.height])
  const { width, height } = turned
  return {
    ...rest,
    image: once(image, key, ({ data }): Bitmap => {
      const into = new Uint8ClampedArray(width * height * 4)
      return { width, height, data: turnedPixels(data, into, 4, image, turned, straighten !== 0) }
    }),
    ...(mask && {
      mask: once(mask, key, ({ data }): Mask => {
        if (mask.width !== image.width || mask.height !== image.height || data.length !== image.width * image.height) {
          throw new Error('The mask does not have the size of the photo.')
        }
        const into = new Uint8Array(width * height)
        return { width, height, data: turnedPixels(data, into, 1, image, turned, straighten !== 0) }
      }),
    }),
    ...(faces && {
      faces: once(faces, key, (all) => all.map((face) => turnedFace(face, turned, rotate === 90 || rotate === 270))),
    }),
  }
}
