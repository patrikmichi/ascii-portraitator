import { hash, type MotionEffect } from '../../engine'
import { cells, smoothstep } from './cells'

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
  // As the pass below, in whole marks: one that is mostly there is there.
  cells: (grid, params, { u_cycle }, seed) => {
    const { columns, rows } = grid
    const coverage = grid.coverage.slice()
    const part = (1 - (params.hold as number)) / 2
    const fade = part * 0.2
    for (let cell = 0; cell < coverage.length; cell++) {
      const column = cell % columns
      const row = Math.floor(cell / columns)
      const own = hash(seed, column + 7919, row + 104729)
      const [x, y] = [(column + 0.5) / columns, (row + 0.5) / rows]
      const along =
        params.order === 'down' ? y : params.order === 'across' ? x : params.order === 'outward' ? Math.hypot(x - 0.5, y - 0.5) * 1.41421356 : undefined
      const order = along === undefined ? own : along + (own - along) * 0.12
      const starts = order * (part - fade)
      const leaves = part + (params.hold as number) + starts
      if (smoothstep(starts, starts + fade, u_cycle) * (1 - smoothstep(leaves, leaves + fade, u_cycle)) < 0.5) coverage[cell] = 0
    }
    return { ...grid, coverage }
  },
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
