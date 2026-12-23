/**
 * Raises local contrast around the eyes, mouth and face, so that the features survive being
 * drawn with a few cells each.
 */
import type { Bitmap, Rect } from '../engine/bitmap'
import { clamp, luma } from '../engine/color'
import type { Face, Point } from './types'

/** An ellipse of full weight that fades out to 1.5 times its size. */
interface Area {
  center: Point
  rx: number
  ry: number
  weight: number
}

/** The parts of one face, with sizes from the distance between its eyes. */
function areas({ box, eyes, mouth }: Face, apart: number): Area[] {
  const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  return [
    { center: middle, rx: box.width / 2, ry: box.height / 2, weight: 0.45 },
    ...eyes.map((center) => ({ center, rx: 0.34 * apart, ry: 0.22 * apart, weight: 1 })),
    { center: mouth, rx: 0.52 * apart, ry: 0.28 * apart, weight: 1 },
  ]
}

function weightAt(parts: readonly Area[], x: number, y: number): number {
  let most = 0
  for (const { center, rx, ry, weight } of parts) {
    const u = (x - center.x) / rx
    const v = (y - center.y) / ry
    // Outside the fade there is nothing to add, and this runs for every pixel around a face.
    if (u * u + v * v >= 2.25) continue
    const t = clamp((1.5 - Math.sqrt(u * u + v * v)) / 0.5)
    most = Math.max(most, weight * t * t * (3 - 2 * t))
  }
  return most
}

/** Average brightness of the subject over a square of `radius` around each pixel of `region`. */
function localMean({ width, height, data }: Bitmap, region: Rect, radius: number): (x: number, y: number) => number {
  const left = Math.max(0, region.x - radius)
  const top = Math.max(0, region.y - radius)
  const right = Math.min(width, region.x + region.width + radius)
  const bottom = Math.min(height, region.y + region.height + radius)
  const stride = right - left + 1
  const sums = new Float64Array(stride * (bottom - top + 1))
  const alphas = new Float64Array(sums.length)
  for (let y = top; y < bottom; y++) {
    let sum = 0
    let alpha = 0
    for (let x = left; x < right; x++) {
      const i = (y * width + x) * 4
      sum += luma([data[i]!, data[i + 1]!, data[i + 2]!]) * data[i + 3]!
      alpha += data[i + 3]!
      const at = (y - top + 1) * stride + x - left + 1
      sums[at] = sums[at - stride]! + sum
      alphas[at] = alphas[at - stride]! + alpha
    }
  }
  return (x, y) => {
    const x0 = Math.max(left, x - radius) - left
    const x1 = Math.min(right, x + radius + 1) - left
    const y0 = (Math.max(top, y - radius) - top) * stride
    const y1 = (Math.min(bottom, y + radius + 1) - top) * stride
    const alpha = alphas[y1 + x1]! - alphas[y0 + x1]! - alphas[y1 + x0]! + alphas[y0 + x0]!
    return alpha > 0 ? (sums[y1 + x1]! - sums[y0 + x1]! - sums[y1 + x0]! + sums[y0 + x0]!) / alpha : 0
  }
}

/** The face in the pixels of a frame that shows `crop` of the photo. */
function inFrame({ box, eyes, mouth, score }: Face, crop: Rect, { width, height }: Bitmap): Face {
  // Both sides of a frame are whole pixels, so that a narrow one has another scale across than down.
  const across = width / crop.width
  const down = height / crop.height
  const point = ({ x, y }: Point): Point => ({ x: (x - crop.x) * across, y: (y - crop.y) * down })
  return {
    box: { ...point(box), width: box.width * across, height: box.height * down },
    eyes: [point(eyes[0]), point(eyes[1])],
    mouth: point(mouth),
    score,
  }
}

/**
 * The frame, which shows `crop` of the photo, with more contrast in the faces' features. Without
 * faces in it, or at strength 0, it is the frame itself.
 */
export function enhanceFaces(frame: Bitmap, faces: readonly Face[], crop: Rect, strength: number): Bitmap {
  if (!strength) return frame
  const { width, height } = frame
  let data: Uint8ClampedArray | undefined
  const done = new Float32Array(faces.length ? width * height : 0)
  for (const face of faces.map((each) => inFrame(each, crop, frame))) {
    const apart = Math.hypot(face.eyes[1].x - face.eyes[0].x, face.eyes[1].y - face.eyes[0].y)
    if (apart < 1) continue
    const parts = areas(face, apart)
    const x0 = Math.max(0, Math.floor(Math.min(...parts.map((a) => a.center.x - 1.5 * a.rx))))
    const y0 = Math.max(0, Math.floor(Math.min(...parts.map((a) => a.center.y - 1.5 * a.ry))))
    const x1 = Math.min(width, Math.ceil(Math.max(...parts.map((a) => a.center.x + 1.5 * a.rx))))
    const y1 = Math.min(height, Math.ceil(Math.max(...parts.map((a) => a.center.y + 1.5 * a.ry))))
    if (x1 <= x0 || y1 <= y0) continue
    data ??= new Uint8ClampedArray(frame.data)
    const radius = Math.max(2, Math.round(0.5 * apart))
    const mean = localMean(frame, { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }, radius)
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const at = y * width + x
        const weight = weightAt(parts, x + 0.5, y + 0.5)
        // Where two faces meet, the stronger one counts.
        if (weight <= done[at]!) continue
        done[at] = weight
        const i = at * 4
        const [r, g, b] = [frame.data[i]!, frame.data[i + 1]!, frame.data[i + 2]!]
        const boost = (luma([r, g, b]) - mean(x, y)) * 2 * strength * weight * 255
        // The same for all channels and within their room, so that skin keeps its hue.
        const change = Math.max(-Math.min(r, g, b), Math.min(255 - Math.max(r, g, b), boost))
        data[i] = r + change
        data[i + 1] = g + change
        data[i + 2] = b + change
      }
    }
  }
  return data ? { width, height, data } : frame
}
