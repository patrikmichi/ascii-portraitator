import type { Rect, Turn } from '../../engine'
import type { Stroke } from './mask'

/** A stroke let go of, as it was drawn on the turned picture, in that picture's pixels. */
export interface Released {
  stroke: Stroke
  image: object
  turn: Turn | undefined
  points: readonly number[]
  radius: number
}

export const strokeColor = (erase: boolean) => (erase ? 'rgb(239 68 68 / 0.55)' : 'rgb(34 197 94 / 0.55)')

/** Keeps released strokes on screen over the part of the picture that is shown, until it has them. */
export function PendingStrokes({ released, crop }: { released: readonly Released[]; crop: Rect }) {
  return (
    <svg
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 size-full"
      viewBox={`${crop.x} ${crop.y} ${crop.width} ${crop.height}`}
      preserveAspectRatio="none"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {released.map(({ stroke, points, radius }, i) => (
        // A point is a line of no length, which the round caps make a dot.
        <path
          key={i}
          data-testid="pending-stroke"
          d={`M${points[0]} ${points[1]}L${points.join(' ')}`}
          stroke={strokeColor(stroke.erase)}
          strokeWidth={radius * 2}
        />
      ))}
    </svg>
  )
}
