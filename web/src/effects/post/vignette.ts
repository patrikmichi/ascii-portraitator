import type { PostEffect } from '../../engine'

export const vignette: PostEffect = {
  kind: 'post',
  id: 'vignette',
  label: 'Vignette',
  params: [
    { id: 'amount', label: 'Amount', type: 'number', default: 0.6, min: 0, max: 1, primary: true },
    { id: 'clear', label: 'Clear area', type: 'number', default: 0.35, min: 0, max: 0.9, primary: true },
    { id: 'color', label: 'Color', type: 'color', default: '#000000', primary: true },
  ],
  passes: [
    {
      shader: `
uniform float u_amount;
uniform float u_clear;
uniform vec3 u_color;
vec4 effect(vec2 position) {
  vec4 color = pixel(position);
  // 0 in the middle, 1 in the corners.
  float away = length(position / u_size - 0.5) * 1.4142;
  return vec4(mix(color.rgb, u_color, smoothstep(u_clear, 1.0, away) * u_amount), color.a);
}`,
    },
  ],
}
