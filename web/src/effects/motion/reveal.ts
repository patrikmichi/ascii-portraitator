import type { MotionEffect } from '../../engine'
import { cells } from './cells'

/** Characters appearing one after another, holding, and leaving in the same order. */
export const reveal: MotionEffect = {
  kind: 'motion',
  id: 'reveal',
  label: 'Reveal',
  params: [
    { id: 'rate', label: 'Times a second', type: 'number', default: 0.33, min: 0, max: 1, motion: true, primary: true },
    {
      id: 'order',
      label: 'Order',
      type: 'choice',
      default: 'scattered',
      options: [
        { value: 'scattered', label: 'Scattered' },
        { value: 'down', label: 'Top to bottom' },
        { value: 'across', label: 'Left to right' },
        { value: 'outward', label: 'From the middle' },
      ],
      primary: true,
    },
    { id: 'hold', label: 'Hold', type: 'number', default: 0.4, min: 0, max: 0.8, primary: true },
  ],
  passes: [
    {
      shader: `${cells}
uniform float u_order;
uniform float u_hold;
vec4 effect(vec2 position) {
  vec4 color = pixel(position);
  ivec2 cell = cellAt(position);
  vec2 place = cellPlace(position);
  float own = hash(cell + ivec2(7919, 104729));
  float order = own;
  if (u_order == 1.0) order = mix(place.y, own, 0.12);
  else if (u_order == 2.0) order = mix(place.x, own, 0.12);
  else if (u_order == 3.0) order = mix(length(place - 0.5) * 1.41421356, own, 0.12);
  // Appearing and leaving take the same share of the time, around the time all are there.
  float part = (1.0 - u_hold) / 2.0;
  float fade = part * 0.2;
  float starts = order * (part - fade);
  float shown = smoothstep(starts, starts + fade, u_cycle);
  float leaves = part + u_hold + starts;
  shown *= 1.0 - smoothstep(leaves, leaves + fade, u_cycle);
  return vec4(color.rgb, color.a * shown);
}`,
    },
  ],
}
