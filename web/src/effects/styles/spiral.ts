import type { StyleEffect } from '../../engine'
import { columnsParam, invertParam, ratioParam, style } from './common'
import { blurred, fields, fineGrid, plate, plateCells } from './field'

export const spiral: StyleEffect = style({
  id: 'spiral',
  label: 'Spiral',
  params: [columnsParam(92), ratioParam('weight', 'Line weight', 1, 0.6, 1.4), ratioParam('center', 'Center from the top', 0.43, 0.15, 0.85), invertParam],
  grid: ({ columns }, aspect) => fineGrid(columns as number, aspect, 4),
  cells: (context) => {
    const sheet = plate(context)
    return plateCells(sheet, blurred(sheet.tone, sheet.cover, sheet.columns, 1), sheet.color)
  },
  // One line winds outward from where the face usually is, and swells with the tone.
  shader: `${fields}
uniform float u_columns;
uniform float u_weight;
uniform float u_center;

vec4 effect(vec2 position) {
  float alpha = subjectAt(position);
  if (alpha == 0.0) return vec4(0.0);
  float pitch = u_size.x / u_columns;
  vec2 middle = u_size * vec2(0.5, u_center);
  vec2 away = position - middle;
  float radius = length(away);
  float turn = atan(away.y, away.x) / 6.2831853;
  float nearest = (floor(radius / pitch - turn + 0.5) + turn) * pitch;
  vec2 on = middle + away / max(radius, 0.001) * nearest;
  float strength = smoothstep(0.16, 0.92, toneAt(on));
  float thickness = pitch * min(0.94, (0.05 + 0.86 * strength) * u_weight);
  float ink = clamp(thickness * 0.5 - abs(radius - nearest) + 0.5, 0.0, min(1.0, thickness));
  return vec4(fieldAt(on, 0), ink * alpha);
}`,
})
