import type { PostEffect } from '../../engine'
import { luminance } from './glsl'

/**
 * What stands out from the ground drawn out into streaks, gathered from the small copy of the
 * image: light over a dark ground, ink over a light one. The ground is read at the corners.
 */
export const lightStreaks: PostEffect = {
  kind: 'post',
  id: 'light-streaks',
  label: 'Light streaks',
  spills: ({ amount }) => (amount as number) > 0,
  params: [
    { id: 'amount', label: 'Amount', type: 'number', default: 0.5, min: 0, max: 1, primary: true },
    { id: 'length', label: 'Length', type: 'number', default: 0.16, min: 0.03, max: 0.35, primary: true },
    { id: 'angle', label: 'Direction', type: 'number', default: 0, min: 0, max: 180, primary: true },
    { id: 'threshold', label: 'Threshold', type: 'number', default: 0.2, min: 0, max: 0.9, primary: true },
  ],
  passes: [
    {
      reduced: true,
      shader: `${luminance}
uniform float u_amount;
uniform float u_length;
uniform float u_angle;
uniform float u_threshold;
/** The middle two of the four corners by brightness, so that a subject in a corner does not count. */
float groundLight() {
  float light[4];
  for (int i = 0; i < 4; i++) {
    vec4 corner = reducedPixel(u_size * (vec2(i & 1, i >> 1) * 0.96 + 0.02));
    light[i] = luminance(corner.rgb * corner.a);
  }
  float low = min(min(light[0], light[1]), min(light[2], light[3]));
  float high = max(max(light[0], light[1]), max(light[2], light[3]));
  return (light[0] + light[1] + light[2] + light[3] - low - high) * 0.5;
}
vec4 effect(vec2 position) {
  vec4 color = pixel(position);
  if (u_amount == 0.0) return color;
  float ground = groundLight();
  bool paper = ground > 0.5;
  float angle = radians(u_angle);
  vec2 way = vec2(cos(angle), sin(angle)) * u_length * u_unit;
  vec3 sum = vec3(0.0);
  float total = 0.0;
  for (int i = -40; i <= 40; i++) {
    float share = float(i) / 40.0;
    float weight = exp(-4.0 * abs(share));
    vec4 near = reducedPixel(position + way * share);
    float apart = (luminance(near.rgb * near.a) - ground) * (paper ? -1.0 : 1.0);
    // On paper it is the ink that shows, as the part of the light it takes away.
    vec3 drawn = paper ? 1.0 - near.rgb : near.rgb;
    sum += drawn * near.a * smoothstep(u_threshold, u_threshold + 0.3, apart) * weight;
    total += weight;
  }
  vec3 streak = min(sum / total * u_amount * 2.6, 1.0);
  if (paper) return vec4(color.rgb * (1.0 - streak * 0.85), color.a);
  // Light is added on top. Where the image is clear, it is as opaque as it is bright.
  float alpha = 1.0 - (1.0 - color.a) * (1.0 - max(streak.r, max(streak.g, streak.b)));
  if (alpha <= 0.0) return vec4(0.0);
  return vec4((color.rgb * color.a * (1.0 - streak) + streak) / alpha, alpha);
}`,
    },
  ],
}
