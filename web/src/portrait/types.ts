import type { Rect } from '../engine'

export interface Point {
  x: number
  y: number
}

/** A face in the pixels of the photo it was found in. */
export interface Face {
  /** From about the eyebrows to the chin. */
  box: Rect
  /** In the order they appear in the picture, from the left. */
  eyes: readonly [Point, Point]
  /** Middle of the mouth. */
  mouth: Point
  /** How sure the detector is, 0 to 1. */
  score: number
}
