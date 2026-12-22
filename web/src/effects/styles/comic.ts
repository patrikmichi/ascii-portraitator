import type { StyleEffect } from '../../engine'
import { columnsParam, invertParam, level, ratioParam, style } from './common'
import { blurred, blurredColor, creases, fields, fineGrid, plate, plateCells } from './field'

export const comic: StyleEffect = style({
  id: 'comic',
  label: 'Comic',
  params: [columnsParam(130), ratioParam('contour', 'Contours', 0.5, 0, 1), ratioParam('dots', 'Dots', 0.6, 0, 1), invertParam],
  planes: 2,
  grid: ({ columns }, aspect) => fineGrid(columns as number, aspect, 4, 720),
  // Color is smoothed into areas. The second plane holds where to draw a line.
  cells: (context) => {
    const sheet = plate(context)
    const radius = Math.max(1, Math.round(sheet.columns / 180))
    const line = creases(sheet.light, sheet.cover, sheet.columns, radius * 2)
    return plateCells(
      sheet,
      blurred(sheet.light, sheet.cover, sheet.columns, radius),
      blurredColor(sheet.color, sheet.cover, sheet.columns, radius),
      (cell) => [level(line[cell]!), 0, 0],
    )
  },
  // Flat inks in three levels of light, dots in the half shadows, and a black line around forms.
  shader: `${fields}
uniform float u_columns;
uniform float u_contour;
uniform float u_dots;

vec4 effect(vec2 position) {
  float alpha = maskAt(position);
  if (alpha == 0.0) return vec4(0.0);
  float light = smoothToneAt(position);
  vec3 base = fieldAt(position, 0);
  base = saturated(base * (1.0 / max(0.2, max(base.r, max(base.g, base.b)))), 1.5);
  float soft = 0.012;
  float mid = smoothstep(0.18 - soft, 0.18 + soft, light);
  float high = smoothstep(0.58 - soft, 0.58 + soft, light);
  vec3 color = mix(mix(base * 0.36, base * 0.76, mid), mix(base, vec3(1.0, 0.98, 0.93), 0.22), high);
  // A screen of dots, larger the darker the half shadow is.
  float pitch = u_size.x / u_columns;
  vec2 turned = mat2(0.7071, -0.7071, 0.7071, 0.7071) * position / pitch;
  float away = length(fract(turned) - 0.5) * pitch;
  float shade = clamp((0.6 - light) / 0.38, 0.0, 1.0) * mid;
  float dot_ = clamp(sqrt(shade) * 0.52 * pitch - away + 0.5, 0.0, 1.0) * step(0.02, shade);
  color = mix(color, base * 0.36, dot_ * u_dots);
  float line = smoothstep(0.78 - 0.45 * u_contour, 0.98 - 0.35 * u_contour, fieldAt(position, 1).r);
  // The silhouette is inked too.
  float rim = u_unit * 0.007 * u_contour;
  float around = min(min(maskAt(position + vec2(rim, 0.0)), maskAt(position - vec2(rim, 0.0))),
    min(maskAt(position + vec2(0.0, rim)), maskAt(position - vec2(0.0, rim))));
  line = max(line, (1.0 - around) * step(0.001, u_contour));
  return vec4(mix(color, vec3(0.07, 0.05, 0.08), line), alpha);
}`,
})
