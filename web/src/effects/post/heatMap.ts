import type { PostEffect } from '../../engine'
import { luminance } from './glsl'

/** The tones of each map, from the darkest to the lightest. */
const maps = {
  thermal: ['#05023A', '#3B0F9E', '#C0176B', '#FF6A00', '#FFE45C'],
  spectrum: ['#2B0A6B', '#0077FF', '#00D68F', '#FFD000', '#FF2D55'],
  ember: ['#0A0205', '#4A0A14', '#B3240C', '#FF8A1F', '#FFF1C9'],
  ocean: ['#020B1F', '#07336B', '#0A7A9C', '#35C9B0', '#E8FFF2'],
}

const channels = (color: string) =>
  [1, 3, 5].map((at) => (Number.parseInt(color.slice(at, at + 2), 16) / 255).toFixed(4)).join(', ')

const stops = Object.values(maps)
  .flatMap((map) => map.map((color) => `vec3(${channels(color)})`))
  .join(', ')

/** The tones of the image in the colors of a thermal picture. */
export const heatMap: PostEffect = {
  kind: 'post',
  id: 'heat-map',
  label: 'Heat map',
  params: [
    { id: 'amount', label: 'Amount', type: 'number', default: 1, min: 0, max: 1, primary: true },
    {
      id: 'map',
      label: 'Colors',
      type: 'choice',
      default: 'thermal',
      options: Object.keys(maps).map((value) => ({ value, label: value[0]!.toUpperCase() + value.slice(1) })),
      primary: true,
    },
    { id: 'shift', label: 'Shift', type: 'number', default: 0, min: 0, max: 1, primary: true },
  ],
  passes: [
    {
      shader: `${luminance}
uniform float u_amount;
uniform float u_map;
uniform float u_shift;
const vec3 stops[20] = vec3[20](${stops});
vec4 effect(vec2 position) {
  vec4 color = pixel(position);
  if (u_amount == 0.0) return color;
  // The curve lifts the dim tones of sparse marks into the brighter colors.
  float light = pow(smoothstep(0.03, 0.8, luminance(color.rgb)), 0.7);
  // There and back, so that a full turn of the shift ends where it began.
  float tone = 1.0 - abs(1.0 - mod(light + 2.0 * u_shift, 2.0));
  float at = tone * 4.0;
  int low = int(min(floor(at), 3.0));
  int first = int(u_map) * 5 + low;
  return vec4(mix(color.rgb, mix(stops[first], stops[first + 1], at - float(low)), u_amount), color.a);
}`,
    },
  ],
}
