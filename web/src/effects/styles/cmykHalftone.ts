import type { StyleEffect } from '../../engine'
import { columnsParam, invertParam, ratioParam, style } from './common'
import { fields, fineGrid, plate, plateCells } from './field'

export const cmykHalftone: StyleEffect = style({
  id: 'cmyk-halftone',
  label: 'CMYK halftone',
  solid: true,
  params: [columnsParam(92), ratioParam('dot', 'Dot size', 1, 0.6, 1.3), ratioParam('black', 'Black ink', 1, 0, 1), invertParam],
  grid: ({ columns }, aspect) => fineGrid(columns as number, aspect, 3),
  cells: (context) => {
    const sheet = plate(context)
    return plateCells(sheet, sheet.tone, sheet.color)
  },
  // Four screens of dots, each turned its own way, printed one over another on off-white paper.
  shader: `${fields}
uniform float u_columns;
uniform float u_dot;
uniform float u_black;

/** Cyan, magenta, yellow and black needed for a color. */
vec4 separated(vec3 color) {
  color = saturated((color - 0.5) * 1.12 + 0.5, 1.15);
  float black = 1.0 - max(color.r, max(color.g, color.b));
  black *= black;
  return vec4(clamp((1.0 - color - black) / max(1.0 - black, 0.001), 0.0, 1.0), black);
}
float screen(vec2 position, float angle, int ink, float pitch) {
  mat2 turn = mat2(cos(angle), sin(angle), -sin(angle), cos(angle));
  vec2 at = position * turn / pitch;
  float covered = 0.0;
  for (int dy = -1; dy <= 1; dy++) {
    for (int dx = -1; dx <= 1; dx++) {
      vec2 middle = turn * ((floor(at) + vec2(dx, dy) + 0.5) * pitch);
      float amount = separated(fieldAt(middle, 0))[ink];
      if (amount < 0.02) continue;
      covered = max(covered, disc(position, middle, sqrt(amount) * 0.66 * u_dot * pitch));
    }
  }
  return covered;
}
vec4 effect(vec2 position) {
  float alpha = subjectAt(position);
  if (alpha == 0.0) return vec4(0.0);
  float pitch = u_size.x / u_columns;
  vec3 color = vec3(0.965, 0.945, 0.9);
  color *= mix(vec3(1.0), vec3(0.0, 0.68, 0.93), screen(position, 0.2618, 0, pitch));
  color *= mix(vec3(1.0), vec3(0.93, 0.1, 0.55), screen(position, 1.309, 1, pitch));
  color *= mix(vec3(1.0), vec3(1.0, 0.9, 0.08), screen(position, 0.0, 2, pitch));
  color *= mix(vec3(1.0), vec3(0.1, 0.09, 0.11), screen(position, 0.7854, 3, pitch) * u_black);
  return vec4(color, alpha);
}`,
})
