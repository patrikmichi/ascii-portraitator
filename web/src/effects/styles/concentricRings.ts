import type { StyleEffect } from '../../engine'
import { columnsParam, invertParam, ratioParam, style } from './common'
import { blurred, blurredColor, fields, fineGrid, plate, plateCells } from './field'

export const concentricRings: StyleEffect = style({
  id: 'concentric-rings',
  label: 'Concentric rings',
  params: [columnsParam(76), ratioParam('gap', 'Gap', 0.18, 0.05, 0.45), ratioParam('arc', 'Arc length', 1.9, 1, 6), invertParam],
  grid: ({ columns }, aspect) => fineGrid(columns as number, aspect, 3),
  cells: (context) => {
    const sheet = plate(context)
    return plateCells(
      sheet,
      blurred(sheet.tone, sheet.cover, sheet.columns, 1),
      blurredColor(sheet.color, sheet.cover, sheet.columns, 1),
    )
  },
  // Rings around the face, each turned its own way and broken into arcs of one color. Arcs of
  // weak tones are thin.
  shader: `${fields}
uniform float u_columns;
uniform float u_gap;
uniform float u_arc;

vec4 effect(vec2 position) {
  float alpha = subjectAt(position);
  if (alpha == 0.0) return vec4(0.0);
  float pitch = u_size.x / u_columns;
  vec2 middle = u_size * vec2(0.5, 0.43);
  vec2 away = position - middle;
  float radius = length(away);
  int ring = int(floor(radius / pitch));
  float held = (float(ring) + 0.5) * pitch;
  float arcs = max(1.0, floor(6.2831853 * (float(ring) + 0.5) / u_arc + 0.5));
  float turn = fract(atan(away.y, away.x) / 6.2831853 + 0.5 + hash(ivec2(ring, 71))) * arcs;
  float angle = ((floor(turn) + 0.5) / arcs - hash(ivec2(ring, 71)) - 0.5) * 6.2831853;
  vec2 on = middle + vec2(cos(angle), sin(angle)) * held;
  float thickness = pitch * (1.0 - u_gap) * (0.22 + 0.78 * smoothstep(0.15, 0.85, toneAt(on)));
  float ink = clamp(thickness * 0.5 - abs(radius - held) + 0.5, 0.0, 1.0);
  float side = (0.5 - abs(fract(turn) - 0.5)) / arcs * 6.2831853 * radius;
  if (ring > 0) ink *= clamp(side - pitch * u_gap * 0.5 + 0.5, 0.0, 1.0);
  return vec4(fieldAt(on, 0), ink * alpha);
}`,
})
