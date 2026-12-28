import type { PostEffect } from '../../engine'

/** The image in large square pixels. */
export const pixelate: PostEffect = {
  kind: 'post',
  moves: true,
  id: 'pixelate',
  label: 'Pixelate',
  params: [
    { id: 'amount', label: 'Amount', type: 'number', default: 1, min: 0, max: 1, primary: true },
    { id: 'block', label: 'Pixel size', type: 'number', default: 0.012, min: 0.003, max: 0.05, primary: true },
  ],
  passes: [
    {
      reach: ({ block }) => block as number,
      shader: `
uniform float u_amount;
uniform float u_block;
vec4 effect(vec2 position) {
  vec4 color = pixel(position);
  if (u_amount == 0.0) return color;
  float side = max(1.0, floor(u_unit * u_block + 0.5));
  vec2 corner = floor(position / side) * side;
  vec4 sum = vec4(0.0);
  for (int i = 0; i < 16; i++) {
    vec4 near = pixel(corner + (vec2(i % 4, i / 4) + 0.5) * side * 0.25);
    sum += vec4(near.rgb * near.a, near.a) / 16.0;
  }
  vec4 mixed = mix(vec4(color.rgb * color.a, color.a), sum, u_amount);
  return mixed.a > 0.0 ? vec4(mixed.rgb / mixed.a, mixed.a) : vec4(0.0);
}`,
    },
  ],
}
