import type { PostEffect } from '../../engine'

/** Light spilling out of the bright parts, gathered from the small copy of the image. */
export const bloom: PostEffect = {
  kind: 'post',
  id: 'bloom',
  label: 'Bloom',
  spills: ({ strength }) => (strength as number) > 0,
  params: [
    { id: 'strength', label: 'Strength', type: 'number', default: 0.5, min: 0, max: 1, primary: true },
    { id: 'radius', label: 'Glow size', type: 'number', default: 0.018, min: 0.004, max: 0.05, primary: true },
    { id: 'threshold', label: 'Threshold', type: 'number', default: 0.6, min: 0, max: 0.9, primary: true },
    { id: 'center', label: 'Position', type: 'point', default: [0.5, 0.5], primary: true, leftOut: true },
    // At the most it reaches past every corner from any place, and the whole picture is lit.
    { id: 'area', label: 'Radius', type: 'number', default: 1.5, min: 0.05, max: 1.5, primary: true, leftOut: true, maxText: 'Whole picture' },
    { id: 'softness', label: 'Softness', type: 'number', default: 0.5, min: 0, max: 1, primary: true, leftOut: true },
    { id: 'spread', label: 'Spread', type: 'number', default: 0.5, min: 0, max: 1, primary: true, leftOut: true },
    { id: 'tint', label: 'Tint', type: 'color', default: '#FFFFFF', primary: true, leftOut: true },
    { id: 'tintAmount', label: 'Tint amount', type: 'number', default: 0, min: 0, max: 1, primary: true, leftOut: true },
  ],
  passes: [
    {
      reduced: true,
      shader: `
uniform float u_strength;
uniform float u_radius;
uniform float u_threshold;
uniform vec2 u_center;
uniform float u_area;
uniform float u_softness;
uniform float u_spread;
uniform vec3 u_tint;
uniform float u_tintAmount;
vec4 effect(vec2 position) {
  vec4 color = pixel(position);
  if (u_strength == 0.0) return color;
  vec3 sum = vec3(0.0);
  float total = 0.0;
  // A spiral covers the disc evenly.
  for (int i = 0; i < 64; i++) {
    float share = (float(i) + 0.5) / 64.0;
    float angle = float(i) * 2.399963;
    vec2 offset = vec2(cos(angle), sin(angle)) * sqrt(share) * u_radius * u_unit;
    vec4 near = reducedPixel(position + offset);
    float light = dot(near.rgb, vec3(0.2126, 0.7152, 0.0722));
    float weight = exp(-5.0 * (1.0 - u_spread) * share);
    sum += near.rgb * near.a * smoothstep(u_threshold, u_threshold + 0.3, light) * weight;
    total += weight;
  }
  vec3 glow = min(sum / total * u_strength * 1.8, 1.0);
  // Tinted light stays as bright as its brightest channel.
  if (u_tintAmount > 0.0) glow = mix(glow, u_tint * max(glow.r, max(glow.g, glow.b)), u_tintAmount);
  float away = distance(position, u_center * u_size) / u_unit;
  if (u_area < 1.5) glow *= 1.0 - smoothstep(u_area, u_area + u_softness * 0.5 + 0.001, away);
  // Light is added on top. Where the image is clear, it is as opaque as it is bright.
  float alpha = 1.0 - (1.0 - color.a) * (1.0 - max(glow.r, max(glow.g, glow.b)));
  if (alpha <= 0.0) return vec4(0.0);
  return vec4((color.rgb * color.a * (1.0 - glow) + glow) / alpha, alpha);
}`,
    },
  ],
}
