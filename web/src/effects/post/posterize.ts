import type { PostEffect } from '../../engine'

/** Each channel in a few flat steps. */
export const posterize: PostEffect = {
  kind: 'post',
  id: 'posterize',
  label: 'Posterize',
  params: [
    { id: 'amount', label: 'Amount', type: 'number', default: 1, min: 0, max: 1, primary: true },
    { id: 'levels', label: 'Levels', type: 'number', default: 5, min: 2, max: 8, step: 1, integer: true, primary: true },
  ],
  passes: [
    {
      shader: `
uniform float u_amount;
uniform float u_levels;
vec4 effect(vec2 position) {
  vec4 color = pixel(position);
  if (u_amount == 0.0) return color;
  vec3 stepped = min(floor(color.rgb * u_levels), u_levels - 1.0) / (u_levels - 1.0);
  return vec4(mix(color.rgb, stepped, u_amount), color.a);
}`,
    },
  ],
}
