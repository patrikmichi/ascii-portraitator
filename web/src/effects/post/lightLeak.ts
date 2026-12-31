import type { PostEffect } from '../../engine'
import { noise } from './glsl'

/** Stray light on the film, coming in from two sides. The seed places it, and its position moves it. */
export const lightLeak: PostEffect = {
  kind: 'post',
  id: 'light-leak',
  label: 'Light leak',
  params: [
    { id: 'amount', label: 'Amount', type: 'number', default: 0.7, min: 0, max: 1, primary: true },
    { id: 'color', label: 'Color', type: 'color', default: '#FF7A2F', primary: true },
    { id: 'center', label: 'Position', type: 'point', default: [0.5, 0.5], primary: true, leftOut: true },
    { id: 'rate', label: 'Swells a second', type: 'number', default: 0, min: 0, max: 1, motion: true },
  ],
  passes: [
    {
      shader: `${noise}
uniform float u_amount;
uniform vec3 u_color;
uniform vec2 u_center;
float leak(vec2 position, int which) {
  float side = hash(ivec2(which, 40)) < 0.5 ? 0.0 : 1.0;
  if (which == 1) side = hash(ivec2(0, 40)) < 0.5 ? 1.0 : 0.0;
  vec2 middle = vec2(side, 0.15 + 0.7 * hash(ivec2(which, 41))) * u_size;
  // Both leaks move with the effect's place.
  middle += (u_center - 0.5) * u_size;
  // Moving, each leak drifts up and down and back, the two against one another.
  middle.y += 0.12 * u_size.y * sin(6.2831853 * u_cycle) * (which == 0 ? 1.0 : -1.0);
  vec2 away = (position - middle) / (u_unit * vec2(0.34, 0.55) * (which == 0 ? 1.0 : 0.65));
  float uneven = noise(position / (u_unit * 0.13) + float(which) * 30.0);
  return exp(-dot(away, away) * (1.4 + 1.6 * uneven));
}
vec4 effect(vec2 position) {
  vec4 color = pixel(position);
  if (u_amount == 0.0) return color;
  vec3 first = u_color * leak(position, 0) * 1.25;
  vec3 second = mix(u_color, vec3(1.0, 0.2, 0.55), 0.7) * leak(position, 1);
  vec3 light = clamp(first + second, 0.0, 1.0) * u_amount * (1.0 + 0.3 * sin(6.2831853 * u_cycle));
  // Screened on, as light adds to what the film already has.
  return vec4(1.0 - (1.0 - color.rgb) * (1.0 - light), color.a);
}`,
    },
  ],
}
