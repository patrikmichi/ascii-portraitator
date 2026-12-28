import type { PostEffect } from '../../engine'
import { linear } from './glsl'

/** Copies of the subject trailing behind it, each fainter than the one before. */
export const echo: PostEffect = {
  kind: 'post',
  id: 'echo',
  label: 'Echo',
  scoped: false,
  spills: ({ amount }) => (amount as number) > 0,
  params: [
    { id: 'amount', label: 'Opacity', type: 'number', default: 0.7, min: 0, max: 1, primary: true },
    { id: 'distance', label: 'Distance', type: 'number', default: 0.16, min: 0.02, max: 0.2, primary: true },
    { id: 'copies', label: 'Copies', type: 'number', default: 3, min: 1, max: 8, step: 1, integer: true, primary: true },
    { id: 'angle', label: 'Direction', type: 'number', default: 0, min: 0, max: 360, primary: true },
  ],
  passes: [
    {
      reach: ({ amount, distance }) => ((amount as number) > 0 ? (distance as number) : 0),
      shader: `${linear}
uniform float u_amount;
uniform float u_distance;
uniform float u_copies;
uniform float u_angle;
vec4 effect(vec2 position) {
  vec4 color = pixel(position);
  float inside = maskAt(position);
  if (inside >= 1.0 || u_amount == 0.0) return color;
  float angle = radians(u_angle);
  vec2 step_ = vec2(cos(angle), sin(angle)) * u_distance * u_unit / u_copies;
  vec4 echoes = vec4(0.0);
  // The nearest copy lies on top.
  for (float i = 1.0; i <= u_copies; i++) {
    vec2 from = position - step_ * i;
    float there = maskAt(from);
    if (there <= 0.0) continue;
    float share = there * u_amount * (1.0 - (i - 1.0) / u_copies);
    echoes += between(from) * share * (1.0 - echoes.a);
  }
  float share = 1.0 - inside;
  echoes *= share;
  vec4 under = vec4(color.rgb * color.a, color.a);
  return straight(echoes + under * (1.0 - echoes.a));
}`,
    },
  ],
}
