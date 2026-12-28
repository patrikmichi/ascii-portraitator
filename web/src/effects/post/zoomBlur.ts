import type { PostEffect } from '../../engine'
import { linear } from './glsl'

/** A rush toward the face: sharp in the middle, streaked toward the edges. */
export const zoomBlur: PostEffect = {
  kind: 'post',
  moves: true,
  id: 'zoom-blur',
  label: 'Zoom blur',
  params: [
    { id: 'amount', label: 'Amount', type: 'number', default: 0.07, min: 0, max: 0.12, primary: true },
    { id: 'clear', label: 'Clear area', type: 'number', default: 0.16, min: 0, max: 0.5, primary: true },
  ],
  passes: [
    {
      reach: ({ amount }) => amount as number,
      shader: `${linear}
uniform float u_amount;
uniform float u_clear;
vec4 effect(vec2 position) {
  if (u_amount == 0.0) return pixel(position);
  vec2 away = position - u_size * vec2(0.5, 0.42);
  float strength = u_amount * smoothstep(u_clear, u_clear + 0.3, length(away) / u_unit);
  if (strength == 0.0) return pixel(position);
  vec4 sum = vec4(0.0);
  for (int i = 0; i < 32; i++) sum += between(position - away * strength * float(i) / 31.0);
  return straight(sum / 32.0);
}`,
    },
  ],
}
