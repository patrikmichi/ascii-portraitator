import type { PostEffect } from '../../engine'
import { linear, luminance } from './glsl'

/** How far the red and blue come apart, as a share of the image's longest edge. */
const split = 0.004

/** A projection in one color: fine lines, edges coming apart and bands of flicker. */
export const hologram: PostEffect = {
  kind: 'post',
  id: 'hologram',
  label: 'Hologram',
  params: [
    { id: 'amount', label: 'Amount', type: 'number', default: 0.85, min: 0, max: 1, primary: true },
    { id: 'color', label: 'Color', type: 'color', default: '#45F0E0', primary: true },
    { id: 'spacing', label: 'Line spacing', type: 'number', default: 0.008, min: 0.003, max: 0.025, primary: true },
    { id: 'flicker', label: 'Flicker', type: 'number', default: 0.5, min: 0, max: 1, primary: true },
    { id: 'phase', label: 'Phase', type: 'number', default: 0, min: 0, max: 1, primary: true },
  ],
  passes: [
    {
      reach: ({ amount }) => (amount as number) * split,
      shader: `${linear}${luminance}
uniform float u_amount;
uniform vec3 u_color;
uniform float u_spacing;
uniform float u_flicker;
uniform float u_phase;
vec4 effect(vec2 position) {
  vec4 color = pixel(position);
  if (u_amount == 0.0) return color;
  vec2 apart = vec2(u_amount * ${split} * u_unit, 0.0);
  vec4 left = straight(between(position - apart));
  vec4 right = straight(between(position + apart));
  // The tone tints toward the color, and its lights toward white.
  float light = luminance(color.rgb);
  vec3 tint = mix(u_color * light * 1.35, vec3(1.0), smoothstep(0.7, 1.0, light) * 0.6) + u_color * 0.06;
  tint.r += (left.r * left.a - color.r * color.a) * 0.7;
  tint.b += (right.b * right.a - color.b * color.a) * 0.7;
  float row = fract(position.y / max(3.0, u_spacing * u_unit) - u_phase * 4.0);
  float line = 0.62 + 0.5 * smoothstep(0.0, 0.5, row) * (1.0 - smoothstep(0.5, 1.0, row)) * 1.5;
  // Two broad bands that travel down the picture, whole turns of the phase apart.
  float height = position.y / u_size.y;
  float band = sin((height * 3.0 - u_phase) * 6.2831853) * sin((height * 7.0 - 2.0 * u_phase) * 6.2831853);
  float glow = line * (1.0 + u_flicker * 0.45 * band);
  return vec4(mix(color.rgb, clamp(tint * glow, 0.0, 1.0), u_amount), color.a);
}`,
    },
  ],
}
