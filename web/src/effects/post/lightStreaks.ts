import type { PostEffect } from '../../engine'
import { luminance } from './glsl'

/** The bright parts drawn out into streaks, gathered from the small copy of the image. */
export const lightStreaks: PostEffect = {
  kind: 'post',
  id: 'light-streaks',
  label: 'Light streaks',
  spills: ({ amount }) => (amount as number) > 0,
  params: [
    { id: 'amount', label: 'Amount', type: 'number', default: 0.7, min: 0, max: 1, primary: true },
    { id: 'length', label: 'Length', type: 'number', default: 0.16, min: 0.03, max: 0.35, primary: true },
    { id: 'angle', label: 'Direction', type: 'number', default: 0, min: 0, max: 180, primary: true },
    { id: 'threshold', label: 'Threshold', type: 'number', default: 0.4, min: 0, max: 0.9, primary: true },
  ],
  passes: [
    {
      reduced: true,
      shader: `${luminance}
uniform float u_amount;
uniform float u_length;
uniform float u_angle;
uniform float u_threshold;
vec4 effect(vec2 position) {
  vec4 color = pixel(position);
  if (u_amount == 0.0) return color;
  float angle = radians(u_angle);
  vec2 way = vec2(cos(angle), sin(angle)) * u_length * u_unit;
  vec3 sum = vec3(0.0);
  float total = 0.0;
  for (int i = -40; i <= 40; i++) {
    float share = float(i) / 40.0;
    float weight = exp(-4.0 * abs(share));
    vec4 near = reducedPixel(position + way * share);
    vec3 light = near.rgb * near.a;
    sum += light * smoothstep(u_threshold, u_threshold + 0.35, luminance(light)) * weight;
    total += weight;
  }
  vec3 glow = min(sum / total * u_amount * 3.0, 1.0);
  // Light is added on top. Where the image is clear, it is as opaque as it is bright.
  float alpha = 1.0 - (1.0 - color.a) * (1.0 - max(glow.r, max(glow.g, glow.b)));
  if (alpha <= 0.0) return vec4(0.0);
  return vec4((color.rgb * color.a * (1.0 - glow) + glow) / alpha, alpha);
}`,
    },
  ],
}
