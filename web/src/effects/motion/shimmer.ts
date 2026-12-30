import type { MotionEffect } from '../../engine'
import { cells } from './cells'

/** Light travelling across the characters, one band at a time. */
export const shimmer: MotionEffect = {
  kind: 'motion',
  id: 'shimmer',
  label: 'Shimmer',
  params: [
    { id: 'rate', label: 'Sweeps a second', type: 'number', default: 0.5, min: 0, max: 2, motion: true, primary: true },
    { id: 'amount', label: 'Light', type: 'number', default: 0.6, min: 0, max: 1, primary: true },
    { id: 'width', label: 'Band width', type: 'number', default: 0.3, min: 0.05, max: 0.6, primary: true },
    { id: 'angle', label: 'Angle', type: 'number', default: 25, min: 0, max: 360 },
  ],
  passes: [
    {
      shader: `${cells}
uniform float u_amount;
uniform float u_width;
uniform float u_angle;
vec4 effect(vec2 position) {
  vec4 color = pixel(position);
  float turn = radians(u_angle);
  vec2 way = vec2(cos(turn), sin(turn));
  // 0 where the band comes in, 1 where it leaves.
  float along = dot(cellPlace(position) - 0.5, way) / (abs(way.x) + abs(way.y)) + 0.5;
  float middle = mix(-u_width, 1.0 + u_width, u_cycle);
  float light = 1.0 - smoothstep(0.0, u_width, abs(along - middle));
  // Bolder too, so that it also shows on ink that is already white.
  return vec4(mix(color.rgb, vec3(1.0), light * u_amount), min(1.0, color.a * (1.0 + 1.5 * light * u_amount)));
}`,
    },
  ],
}
