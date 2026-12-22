import type { PostEffect } from '../../engine'

/** Light spilling out of the bright parts, gathered from the small copy of the image. */
export const bloom: PostEffect = {
  kind: 'post',
  id: 'bloom',
  label: 'Bloom',
  spills: ({ strength }) => (strength as number) > 0,
  params: [
    { id: 'strength', label: 'Strength', type: 'number', default: 0.5, min: 0, max: 1, primary: true },
    { id: 'radius', label: 'Radius', type: 'number', default: 0.018, min: 0.004, max: 0.05, primary: true },
    { id: 'threshold', label: 'Threshold', type: 'number', default: 0.6, min: 0, max: 0.9, primary: true },
  ],
  passes: [
    {
      reduced: true,
      shader: `
uniform float u_strength;
uniform float u_radius;
uniform float u_threshold;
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
    float weight = exp(-2.5 * share);
    sum += near.rgb * near.a * smoothstep(u_threshold, u_threshold + 0.3, light) * weight;
    total += weight;
  }
  vec3 glow = min(sum / total * u_strength * 1.8, 1.0);
  // Light is added on top. Where the image is clear, it is as opaque as it is bright.
  float alpha = 1.0 - (1.0 - color.a) * (1.0 - max(glow.r, max(glow.g, glow.b)));
  if (alpha <= 0.0) return vec4(0.0);
  return vec4((color.rgb * color.a * (1.0 - glow) + glow) / alpha, alpha);
}`,
    },
  ],
}
