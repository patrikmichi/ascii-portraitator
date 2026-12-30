import type { PostEffect } from '../../engine'

/** How far beyond the shift of a band its red and blue go. */
const split = 0.25

/** Bands of the image thrown sideways, with their colors coming apart. Placed by the seed. */
export const glitch: PostEffect = {
  kind: 'post',
  moves: true,
  id: 'glitch',
  label: 'Glitch',
  params: [
    { id: 'amount', label: 'Shift', type: 'number', default: 0.025, min: 0, max: 0.06, primary: true },
    { id: 'density', label: 'Bands', type: 'number', default: 0.18, min: 0, max: 1, primary: true },
    { id: 'rate', label: 'Changes a second', type: 'number', default: 0, min: 0, max: 12, motion: true },
  ],
  passes: [
    {
      reach: ({ amount }) => (amount as number) * (1 + split),
      shader: `
uniform float u_amount;
uniform float u_density;
vec4 effect(vec2 position) {
  float shift = 0.0;
  // Broad bands, and thin ones across them.
  for (int size = 0; size < 2; size++) {
    float height = size == 0 ? 0.035 : 0.006;
    int band = int(floor(position.y / (u_unit * height)));
    // Each step of a moving picture throws other bands.
    int draw = size * 3 + int(u_step) * 16;
    if (hash(ivec2(band, draw)) < u_density * (size == 0 ? 0.6 : 1.0)) {
      float to = (hash(ivec2(band, draw + 1)) * 2.0 - 1.0) * (size == 0 ? 1.0 : 0.5);
      shift = clamp(shift + to, -1.0, 1.0);
    }
  }
  if (shift == 0.0 || u_amount == 0.0) return pixel(position);
  vec2 from = position + vec2(floor(shift * u_amount * u_unit), 0.0);
  vec2 apart = vec2(shift * u_amount * u_unit * ${split}, 0.0);
  vec4 middle = pixel(from);
  vec4 red = pixel(from + apart);
  vec4 blue = pixel(from - apart);
  float alpha = max(middle.a, max(red.a, blue.a));
  if (alpha <= 0.0) return vec4(0.0);
  return vec4(vec3(red.r * red.a, middle.g * middle.a, blue.b * blue.a) / alpha, alpha);
}`,
    },
  ],
}
