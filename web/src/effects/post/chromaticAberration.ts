import type { PostEffect } from '../../engine'

/** A lens that bends red and blue differently, more toward the corners. */
export const chromaticAberration: PostEffect = {
  kind: 'post',
  moves: true,
  id: 'chromatic-aberration',
  label: 'Chromatic aberration',
  params: [{ id: 'amount', label: 'Amount', type: 'number', default: 0.003, min: 0, max: 0.02, primary: true }],
  passes: [
    {
      reach: ({ amount }) => amount as number,
      shader: `
uniform float u_amount;
vec4 effect(vec2 position) {
  vec4 middle = pixel(position);
  if (u_amount == 0.0) return middle;
  // At most as long as the amount, in the corners of a square.
  vec2 offset = (position - u_size * 0.5) / (u_unit * 0.5) * u_amount * u_unit / 1.4143;
  vec4 red = pixel(position + offset);
  vec4 blue = pixel(position - offset);
  float alpha = max(middle.a, max(red.a, blue.a));
  if (alpha <= 0.0) return vec4(0.0);
  return vec4(vec3(red.r * red.a, middle.g * middle.a, blue.b * blue.a) / alpha, alpha);
}`,
    },
  ],
}
