import type { PostEffect } from '../../engine'
import { linear } from './glsl'

/** The image rippling, across and down. The seed sets where the ripples start. */
export const wave: PostEffect = {
  kind: 'post',
  moves: true,
  id: 'wave',
  label: 'Wave',
  params: [
    { id: 'amount', label: 'Amount', type: 'number', default: 0.012, min: 0, max: 0.04, primary: true },
    { id: 'length', label: 'Wave length', type: 'number', default: 0.2, min: 0.04, max: 0.5, primary: true },
    { id: 'rate', label: 'Waves a second', type: 'number', default: 0, min: 0, max: 3, motion: true },
  ],
  passes: [
    {
      reach: ({ amount }) => (amount as number) * 1.2,
      shader: `${linear}
uniform float u_amount;
uniform float u_length;
vec4 effect(vec2 position) {
  if (u_amount == 0.0) return pixel(position);
  vec2 turn = position.yx / (u_length * u_unit) * 6.2831853 + (vec2(hash(ivec2(3, 1)), hash(ivec2(3, 2))) + u_cycle) * 6.2831853;
  return straight(between(position + sin(turn) * vec2(1.0, 0.6) * u_amount * u_unit));
}`,
    },
  ],
}
