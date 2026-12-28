import { curvePoints, type Curve, type CurvePoint } from '../../engine'

const within = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value))
const tone = (value: number) => within(Math.round(value), 0, 255)

/** Where a point may go: between its neighbors, a whole tone from each. */
export function movePoint(points: Curve, at: number, x: number, y: number): Curve {
  const low = at > 0 ? points[at - 1]![0] + 1 : 0
  const high = at < points.length - 1 ? points[at + 1]![0] - 1 : 255
  // Points closer together than a whole tone leave this one where it is.
  const to: CurvePoint = [low <= high ? within(tone(x), low, high) : points[at]![0], tone(y)]
  return points.map((point, i) => (i === at ? to : point))
}

/**
 * The curve with a point at this input, and where it is. A point already there is chosen instead;
 * nothing is added to a full curve.
 */
export function addPoint(points: Curve, x: number, y: number): { points: Curve; at: number } | undefined {
  const input = tone(x)
  const near = points.findIndex(([at]) => Math.abs(at - input) < 1)
  if (near >= 0) return { points, at: near }
  if (points.length >= curvePoints.max) return
  const after = points.findIndex(([at]) => at > input)
  const at = after < 0 ? points.length : after
  return { points: [...points.slice(0, at), [input, tone(y)], ...points.slice(at)], at }
}

/** Whether a point can be taken off, which the two ends cannot. */
export const removable = (points: Curve, at: number) => at > 0 && at < points.length - 1 && points.length > curvePoints.min

export const removePoint = (points: Curve, at: number): Curve => (removable(points, at) ? points.filter((_, i) => i !== at) : points)

/** The input in the middle of the widest free stretch, where a new point has most room. */
export function roomiestInput(points: Curve): number {
  // One past each end of the tones, so that the stretches outside the points count like those between.
  const marks = [-1, ...points.map(([x]) => x), 256]
  const gaps = marks.slice(1).map((x, i) => ({ middle: (x + marks[i]!) / 2, width: x - marks[i]! }))
  return tone(gaps.reduce((widest, gap) => (gap.width > widest.width ? gap : widest)).middle)
}
