import type { PostEffect } from '../../engine'

export const vignette: PostEffect = {
  kind: 'post',
  id: 'vignette',
  label: 'Vignette',
  params: [
    { id: 'amount', label: 'Amount', type: 'number', default: 0.6, min: 0, max: 1, primary: true },
    { id: 'clear', label: 'Clear area', type: 'number', default: 0.35, min: 0, max: 0.9, primary: true },
    { id: 'color', label: 'Color', type: 'color', default: '#000000', primary: true },
    { id: 'center', label: 'Position', type: 'point', default: [0.5, 0.5], primary: true, leftOut: true },
    { id: 'scale', label: 'Size', type: 'number', default: 1, min: 0.2, max: 2, primary: true, leftOut: true },
    { id: 'softness', label: 'Softness', type: 'number', default: 0.5, min: 0, max: 1, primary: true, leftOut: true },
    { id: 'roundness', label: 'Roundness', type: 'number', default: 0, min: 0, max: 1, primary: true, leftOut: true },
  ],
  passes: [
    {
      shader: `
uniform float u_amount;
uniform float u_clear;
uniform vec3 u_color;
uniform vec2 u_center;
uniform float u_scale;
uniform float u_softness;
uniform float u_roundness;
vec4 effect(vec2 position) {
  vec4 color = pixel(position);
  // As a share of the way from the middle to a corner of the picture.
  vec2 from = position / u_size - u_center;
  float away = length(from) * 1.4142;
  // An oval of the picture's own shape, or toward a circle.
  if (u_roundness > 0.0) away = mix(away, length(from * u_size) / (length(u_size) * 0.5), u_roundness);
  away /= u_scale;
  float end = u_softness == 0.5 ? 1.0 : u_clear + max(0.001, (1.0 - u_clear) * 2.0 * u_softness);
  return vec4(mix(color.rgb, u_color, smoothstep(u_clear, end, away) * u_amount), color.a);
}`,
    },
  ],
}
