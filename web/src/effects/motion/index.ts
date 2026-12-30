import type { MotionEffect } from '../../engine'
import { reveal } from './reveal'
import { shimmer } from './shimmer'

/** In the order they apply: light falls on the characters that are there. */
export const motion: MotionEffect[] = [shimmer, reveal]
