import type { ParamValue } from './effect'

/** Input and output of a tone, both from 0 to 255. */
export type CurvePoint = readonly [x: number, y: number]
/** 2 to 8 points with x strictly rising, by at least `curvePoints.gap`. */
export type Curve = readonly CurvePoint[]

/** A gap between points keeps the slopes between them finite. */
export const curvePoints = { min: 2, max: 8, gap: 1 / 256 }

/**
 * The curve through the points: a monotone cubic, which never goes beyond the two points it is
 * between. Before the first point and after the last it keeps their value.
 */
export function curveFunction(points: Curve): (x: number) => number {
  const last = points.length - 1
  const slopes = points.slice(1).map(([x, y], i) => (y - points[i]![1]) / (x - points[i]![0]))
  const tangents = points.map((_, i) => {
    if (i === 0) return slopes[0]!
    if (i === last) return slopes[last - 1]!
    // Flat where the points turn around.
    return slopes[i - 1]! * slopes[i]! <= 0 ? 0 : (slopes[i - 1]! + slopes[i]!) / 2
  })
  // Fritsch and Carlson: tangents this short keep each piece between its ends.
  slopes.forEach((slope, i) => {
    if (slope === 0) {
      tangents[i] = tangents[i + 1] = 0
      return
    }
    const length = Math.hypot(tangents[i]! / slope, tangents[i + 1]! / slope)
    if (length > 3) {
      tangents[i] = (tangents[i]! * 3) / length
      tangents[i + 1] = (tangents[i + 1]! * 3) / length
    }
  })
  return (x) => {
    if (x <= points[0]![0]) return points[0]![1]
    if (x >= points[last]![0]) return points[last]![1]
    const i = points.findIndex(([at]) => at > x) - 1
    const [left, low] = points[i]!
    const [right, high] = points[i + 1]!
    const width = right - left
    const t = (x - left) / width
    const value =
      (2 * t ** 3 - 3 * t ** 2 + 1) * low +
      (t ** 3 - 2 * t ** 2 + t) * width * tangents[i]! +
      (3 * t ** 2 - 2 * t ** 3) * high +
      (t ** 3 - t ** 2) * width * tangents[i + 1]!
    return Math.max(0, Math.min(255, value))
  }
}

/** Whether two values of a setting are the same, curves point by point. */
export function sameValue(one: ParamValue | undefined, other: ParamValue | undefined): boolean {
  if (typeof one !== 'object' || typeof other !== 'object') return one === other
  return one.length === other.length && one.every(([x, y], i) => x === other[i]![0] && y === other[i]![1])
}
