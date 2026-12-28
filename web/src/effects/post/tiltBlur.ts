import type { Pass, PostEffect } from '../../engine'
import { linear } from './glsl'

/** One direction of a bell-shaped blur, as wide as the distance from the sharp band asks. */
const blur = (across: string): Pass => ({
  reach: ({ amount }) => amount as number,
  shader: `${linear}
uniform float u_amount;
uniform float u_focus;
uniform float u_band;
vec4 effect(vec2 position) {
  float radius = u_amount * u_unit * smoothstep(u_band, u_band + 0.25, abs(position.y / u_size.y - u_focus));
  if (radius == 0.0) return pixel(position);
  vec4 sum = vec4(0.0);
  float total = 0.0;
  for (int i = -20; i <= 20; i++) {
    float share = float(i) / 20.0;
    float weight = exp(-3.0 * share * share);
    // Along one axis there are only two pixels to read between.
    float at = share * radius;
    vec2 low = position + ${across} * floor(at);
    sum += mix(weighted(low), weighted(low + ${across}), fract(at)) * weight;
    total += weight;
  }
  return straight(sum / total);
}`,
})

/** A shallow depth of field: one level band stays sharp. */
export const tiltBlur: PostEffect = {
  kind: 'post',
  moves: true,
  id: 'tilt-blur',
  label: 'Tilt blur',
  params: [
    { id: 'amount', label: 'Amount', type: 'number', default: 0.018, min: 0, max: 0.035, primary: true },
    { id: 'focus', label: 'Focus height', type: 'number', default: 0.42, min: 0, max: 1, primary: true },
    { id: 'band', label: 'Sharp band', type: 'number', default: 0.14, min: 0, max: 0.4, primary: true },
  ],
  passes: [blur('vec2(1.0, 0.0)'), blur('vec2(0.0, 1.0)')],
}
