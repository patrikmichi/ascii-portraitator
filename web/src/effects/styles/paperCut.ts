import type { StyleEffect } from '../../engine'
import { columnsParam, invertParam, ratioParam, style } from './common'
import { blurred, blurredColor, fields, fineGrid, plate, plateCells } from './field'

export const paperCut: StyleEffect = style({
  id: 'paper-cut',
  label: 'Paper cut',
  solid: true,
  params: [
    columnsParam(90),
    { id: 'layers', label: 'Layers', type: 'number', default: 5, min: 3, max: 7, step: 1, integer: true, primary: true },
    ratioParam('depth', 'Shadow', 0.6, 0, 1),
    invertParam,
  ],
  grid: ({ columns }, aspect) => fineGrid(columns as number, aspect, 3, 640),
  // Only broad shapes can be cut with scissors.
  cells: (context) => {
    const sheet = plate(context)
    const radius = Math.max(1, Math.round(sheet.columns / 120))
    return plateCells(
      sheet,
      blurred(sheet.light, sheet.cover, sheet.columns, radius),
      blurredColor(sheet.color, sheet.cover, sheet.columns, radius * 4),
    )
  },
  // Lighter sheets lie on darker ones and cast a soft shadow onto them.
  shader: `${fields}
uniform float u_layers;
uniform float u_depth;

/** The sheet on top at a place, 0 for the background. */
float sheetAt(vec2 position) {
  if (subjectAt(position) < 0.5) return 0.0;
  return 1.0 + min(u_layers - 1.0, floor(clamp((smoothToneAt(position) - 0.12) / 0.76, 0.0, 1.0) * u_layers));
}
vec4 effect(vec2 position) {
  float here = sheetAt(position);
  vec2 fall = vec2(0.6, 0.8) * u_unit * 0.016;
  float shadow = 0.0;
  for (int i = 1; i <= 5; i++) {
    if (sheetAt(position - fall * float(i) / 5.0) > here) shadow += 0.2;
  }
  shadow *= u_depth * 0.75;
  if (here == 0.0) return vec4(0.0, 0.0, 0.0, shadow * 0.8);
  vec3 tint = fieldAt(position, 0);
  float lit = mix(0.1, 0.94, (here - 1.0) / (u_layers - 1.0));
  float own = max(0.06, dot(tint, vec3(0.2126, 0.7152, 0.0722)));
  vec3 color = tint * min(lit / own, 1.0 / max(own, max(tint.r, max(tint.g, tint.b))));
  color = mix(color, vec3(1.0, 0.97, 0.92), max(0.0, lit - own) * 0.55);
  float fibre = noise(position / max(1.0, u_unit * 0.0018)) - 0.5;
  // The cut edge catches the light.
  float cut = sheetAt(position - fall * 0.14) < here ? 0.1 : 0.0;
  color = clamp(color + fibre * 0.06 + cut, 0.0, 1.0) * (1.0 - shadow);
  return vec4(color, 1.0);
}`,
})
