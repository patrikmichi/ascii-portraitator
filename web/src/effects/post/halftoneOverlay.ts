import type { PostEffect } from '../../engine'
import { luminance } from './glsl'

/** A printer's screen over the image: dots that grow where it is darker. */
export const halftoneOverlay: PostEffect = {
  kind: 'post',
  id: 'halftone-overlay',
  label: 'Halftone overlay',
  params: [
    { id: 'amount', label: 'Amount', type: 'number', default: 0.6, min: 0, max: 1, primary: true },
    { id: 'dot', label: 'Dot spacing', type: 'number', default: 0.009, min: 0.004, max: 0.03, primary: true },
  ],
  passes: [
    {
      reach: ({ dot }) => (dot as number) * 1.5,
      shader: `${luminance}
uniform float u_amount;
uniform float u_dot;
vec4 effect(vec2 position) {
  vec4 color = pixel(position);
  if (u_amount == 0.0) return color;
  float pitch = u_unit * u_dot;
  mat2 turn = mat2(0.9239, 0.3827, -0.3827, 0.9239);
  vec2 middle = turn * ((floor(position * turn / pitch) + 0.5) * pitch);
  // Clear places have no tone to print.
  vec4 tone = pixel(middle);
  float dark = (1.0 - luminance(tone.rgb)) * tone.a;
  float ink = clamp(sqrt(dark) * 0.68 * pitch - distance(position, middle) + 0.5, 0.0, 1.0);
  vec3 printed = mix(mix(color.rgb, vec3(1.0), 0.22), color.rgb * 0.42, ink);
  return vec4(mix(color.rgb, printed, u_amount), color.a);
}`,
    },
  ],
}
