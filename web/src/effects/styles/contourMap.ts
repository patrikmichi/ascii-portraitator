import type { StyleEffect } from '../../engine'
import { columnsParam, invertParam, ratioParam, style } from './common'
import { blurred, fields, fineGrid, plate, plateCells } from './field'

export const contourMap: StyleEffect = style({
  id: 'contour-map',
  label: 'Contour map',
  params: [
    columnsParam(80),
    { id: 'levels', label: 'Levels', type: 'number', default: 12, min: 6, max: 30, step: 1, integer: true, primary: true },
    ratioParam('weight', 'Line weight', 1.4, 0.5, 2),
    ratioParam('tint', 'Height tint', 0.65, 0, 1),
    invertParam,
  ],
  grid: ({ columns }, aspect) => fineGrid(columns as number, aspect, 3, 640),
  cells: (context) => {
    const sheet = plate(context)
    const radius = Math.max(1, Math.round(sheet.columns / 240))
    return plateCells(sheet, blurred(sheet.tone, sheet.cover, sheet.columns, radius), sheet.color)
  },
  // Tone is read as height, with a line at every step and a heavier one at every fifth.
  shader: `${fields}
uniform float u_levels;
uniform float u_weight;
uniform float u_tint;

vec4 effect(vec2 position) {
  float alpha = maskAt(position);
  if (alpha == 0.0) return vec4(0.0);
  float height = smoothToneAt(position) * u_levels;
  vec2 slope = vec2(
    smoothToneAt(position + vec2(1.0, 0.0)) - smoothToneAt(position - vec2(1.0, 0.0)),
    smoothToneAt(position + vec2(0.0, 1.0)) - smoothToneAt(position - vec2(0.0, 1.0))
  ) * 0.5 * u_levels;
  float step_ = floor(height + 0.5);
  float away = abs(height - step_) / max(length(slope), 0.0005);
  float width = max(1.0, u_unit * 0.0012 * u_weight) * (mod(step_, 5.0) == 0.0 ? 2.4 : 1.0);
  float line = clamp(width * 0.5 - away + 0.5, 0.0, 1.0);
  // The outline of the subject is the coast.
  float rim = max(1.0, u_unit * 0.003 * u_weight);
  float around = min(min(maskAt(position + vec2(rim, 0.0)), maskAt(position - vec2(rim, 0.0))),
    min(maskAt(position + vec2(0.0, rim)), maskAt(position - vec2(0.0, rim))));
  line = max(line, clamp((0.5 - around) * 4.0, 0.0, 1.0));
  float shade = floor(height) / u_levels;
  vec3 color = fieldAt(position, 0);
  return vec4(color, max(line, u_tint * (0.15 + 0.7 * shade)) * alpha);
}`,
})
