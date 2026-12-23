import type { PostEffect } from '../../engine'
import { luminance } from './glsl'

/** The tones of the image in two inks, one for the shadows and one for the lights. */
export const duotone: PostEffect = {
  kind: 'post',
  id: 'duotone',
  label: 'Duotone',
  params: [
    { id: 'amount', label: 'Amount', type: 'number', default: 1, min: 0, max: 1, primary: true },
    { id: 'shadows', label: 'Shadows', type: 'color', default: '#23155B', primary: true },
    { id: 'lights', label: 'Lights', type: 'color', default: '#FFB59A', primary: true },
  ],
  passes: [
    {
      shader: `${luminance}
uniform float u_amount;
uniform vec3 u_shadows;
uniform vec3 u_lights;
vec4 effect(vec2 position) {
  vec4 color = pixel(position);
  if (u_amount == 0.0) return color;
  float light = smoothstep(0.04, 0.94, luminance(color.rgb));
  return vec4(mix(color.rgb, mix(u_shadows, u_lights, light), u_amount), color.a);
}`,
    },
  ],
}
