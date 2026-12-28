import type { PostEffect } from '../../engine'
import { linear, noise } from './glsl'

/** As far as a wave moves the picture for each unit of its length before it stretches it apart. */
const steepest = 0.4

/**
 * The picture drawn out in slow swirls, like marbled ink. The seed sets where they lie. It is
 * made of waves that move one axis by an amount read along the other, which cannot fold the
 * picture over itself however strong they are.
 */
export const liquid: PostEffect = {
  kind: 'post',
  id: 'liquid',
  label: 'Liquid',
  spills: ({ amount }) => (amount as number) > 0,
  params: [
    { id: 'amount', label: 'Amount', type: 'number', default: 0.05, min: 0, max: 0.1, primary: true },
    { id: 'swirl', label: 'Swirl size', type: 'number', default: 0.17, min: 0.08, max: 0.5, primary: true },
    { id: 'phase', label: 'Flow', type: 'number', default: 0, min: 0, max: 1, primary: true },
  ],
  passes: [
    {
      // Each axis moves by the amount at most, so both together by less than one and a half.
      reach: ({ amount, swirl }) => Math.min(amount as number, (swirl as number) * steepest) * 1.5,
      shader: `${linear}${noise}
uniform float u_amount;
uniform float u_swirl;
uniform float u_phase;
float wave(float at, float row) { return noise(vec2(at, row)) * 2.0 - 1.0; }
vec4 effect(vec2 position) {
  if (u_amount == 0.0) return pixel(position);
  float turn = u_phase * 6.2831853;
  vec2 flow = vec2(cos(turn), sin(turn)) * 0.6;
  float size = u_swirl * u_unit;
  float far = min(u_amount, u_swirl * ${steepest}) * u_unit;
  vec2 at = position;
  // Waves laid across each other make the veins of marble.
  at.x += far * wave(at.y / size + flow.x, 3.5);
  at.y += far * wave(at.x / size + flow.y, 11.5);
  at.x += far * 0.5 * wave(at.y / size * 2.0 - flow.y, 19.5);
  return straight(between(at));
}`,
    },
  ],
}
