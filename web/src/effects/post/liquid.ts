import type { PostEffect } from '../../engine'
import { linear, noise } from './glsl'

/** The picture drawn out in slow swirls, like marbled ink. The seed sets where they lie. */
export const liquid: PostEffect = {
  kind: 'post',
  id: 'liquid',
  label: 'Liquid',
  spills: ({ amount }) => (amount as number) > 0,
  params: [
    { id: 'amount', label: 'Amount', type: 'number', default: 0.025, min: 0, max: 0.05, primary: true },
    { id: 'swirl', label: 'Swirl size', type: 'number', default: 0.22, min: 0.08, max: 0.5, primary: true },
    { id: 'phase', label: 'Flow', type: 'number', default: 0, min: 0, max: 1, primary: true },
  ],
  passes: [
    {
      // Each axis moves by the amount at most, so both together by less than one and a half.
      reach: ({ amount }) => (amount as number) * 1.5,
      shader: `${linear}${noise}
uniform float u_amount;
uniform float u_swirl;
uniform float u_phase;
vec4 effect(vec2 position) {
  if (u_amount == 0.0) return pixel(position);
  float turn = u_phase * 6.2831853;
  vec2 at = position / (u_swirl * u_unit) + vec2(cos(turn), sin(turn)) * 0.6;
  // Noise bent by noise makes the veins of marble.
  vec2 bent = at + vec2(noise(at + 17.3), noise(at + 41.9)) * 1.8;
  vec2 move = vec2(noise(bent + 5.1), noise(bent + 29.7)) * 2.0 - 1.0;
  return straight(between(position + move * u_amount * u_unit));
}`,
    },
  ],
}
