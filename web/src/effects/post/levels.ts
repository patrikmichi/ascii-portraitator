import type { PostEffect } from '../../engine'

/** Sets which tones of the picture become black and white, and where the middle falls. */
export const levels: PostEffect = {
  kind: 'post',
  id: 'levels',
  label: 'Levels',
  params: [
    { id: 'black', label: 'Black point', type: 'number', default: 0, min: 0, max: 255, step: 1, integer: true, primary: true },
    { id: 'white', label: 'White point', type: 'number', default: 255, min: 0, max: 255, step: 1, integer: true, primary: true },
    // Above 1 brightens the middle.
    { id: 'midtones', label: 'Midtones', type: 'number', default: 1, min: 0.2, max: 5, step: 0.01, primary: true },
  ],
  passes: [
    {
      shader: `
uniform float u_black;
uniform float u_white;
uniform float u_midtones;
vec4 effect(vec2 position) {
  vec4 color = pixel(position);
  if (u_black == 0.0 && u_white == 255.0 && u_midtones == 1.0) return color;
  // A white point at or below the black one leaves a hard step there.
  vec3 spread = clamp((color.rgb * 255.0 - u_black) / max(u_white - u_black, 1.0), 0.0, 1.0);
  return vec4(pow(spread, vec3(1.0 / u_midtones)), color.a);
}`,
    },
  ],
}
