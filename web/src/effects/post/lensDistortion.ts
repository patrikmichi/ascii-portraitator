import type { PostEffect } from '../../engine'
import { linear } from './glsl'

/** How strongly the lens bends at the largest amount. */
const bend = 0.3

/**
 * A wide lens that swells the middle, or with a negative amount pinches it. It reaches as far as
 * half the picture's diagonal from its middle, so that with the middle in place the corners stay.
 */
export const lensDistortion: PostEffect = {
  kind: 'post',
  moves: true,
  id: 'lens-distortion',
  label: 'Lens distortion',
  params: [
    { id: 'amount', label: 'Amount', type: 'number', default: 0.7, min: -0.6, max: 1, primary: true },
    { id: 'center', label: 'Position', type: 'point', default: [0.5, 0.5], primary: true, leftOut: true },
  ],
  passes: [
    {
      // No pixel moves further than this share of the longest edge.
      reach: ({ amount }) => (0.28 * Math.abs(amount as number) * bend) / (1 + (amount as number) * bend),
      shader: `${linear}
uniform float u_amount;
uniform vec2 u_center;
vec4 effect(vec2 position) {
  if (u_amount == 0.0) return pixel(position);
  float k = u_amount * ${bend};
  vec2 away = position - u_size * u_center;
  float square = min(1.0, dot(away, away) / dot(u_size * 0.5, u_size * 0.5));
  return straight(between(u_size * u_center + away * (1.0 + k * square) / (1.0 + k)));
}`,
    },
  ],
}
