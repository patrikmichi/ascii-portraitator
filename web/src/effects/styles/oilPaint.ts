import type { StyleEffect } from '../../engine'
import { columnsParam, invertParam, level, ratioParam, style } from './common'
import { blurred, blurredColor, directions, fields, fineGrid, gradient, plate, plateCells, signed } from './field'

export const oilPaint: StyleEffect = style({
  id: 'oil-paint',
  label: 'Oil paint',
  solid: true,
  params: [
    columnsParam(48),
    ratioParam('brush', 'Brush size', 1, 0.7, 1.4),
    ratioParam('relief', 'Impasto', 0.6, 0, 1),
    invertParam,
  ],
  planes: 2,
  grid: ({ columns }, aspect) => fineGrid(columns as number, aspect, 8, 720),
  // The second plane holds the way the brush goes, along the forms, and where detail is.
  cells: (context) => {
    const sheet = plate(context)
    const { columns, cover } = sheet
    const radius = Math.max(1, Math.round(columns / 120))
    const soft = blurred(sheet.light, cover, columns, radius)
    const [cos, sin] = directions(soft, cover, columns, radius * 4, -1.1)
    const steep = blurred(
      Float32Array.from(soft, (_, cell) => Math.hypot(...gradient(soft, columns, cell))),
      cover,
      columns,
      radius * 2,
    )
    return plateCells(sheet, sheet.tone, blurredColor(sheet.color, cover, columns, 1), (cell) => [
      signed(cos[cell]!),
      signed(sin[cell]!),
      level(Math.min(1, steep[cell]! * columns * 0.09)),
    ])
  },
  // Broad strokes lie over a flat underpainting, and fine ones over them where there is detail.
  shader: `${fields}
uniform float u_columns;
uniform float u_brush;
uniform float u_relief;

vec4 effect(vec2 position) {
  float alpha = subjectAt(position);
  if (alpha == 0.0) return vec4(0.0);
  vec3 color = fieldAt(position, 0);
  for (int pass_ = 0; pass_ < 2; pass_++) {
    float spacing = u_size.x / u_columns * (pass_ == 0 ? 1.0 : 0.45);
    ivec2 home = ivec2(floor(position / spacing));
    // The two topmost strokes here: how high each lies, what color it has and how much it covers.
    float top = -1.0, next = -1.0;
    vec4 first = vec4(0.0), second = vec4(0.0);
    for (int dy = -2; dy <= 2; dy++) {
      for (int dx = -2; dx <= 2; dx++) {
        ivec2 spot = home + ivec2(dx, dy) + pass_ * 3000;
        float high = hash(spot);
        if (high <= next) continue;
        vec2 jitter = vec2(hash(spot + ivec2(700, 0)), hash(spot + ivec2(0, 700))) - 0.5;
        vec2 middle = (vec2(home + ivec2(dx, dy)) + 0.5 + jitter * 0.8) * spacing;
        vec3 way = fieldAt(middle, 1);
        if (pass_ == 1 && way.b < 0.25 + 0.3 * hash(spot + ivec2(350, 350))) continue;
        vec2 twice = way.rg * 2.0 - 1.0;
        float angle = 0.5 * atan(twice.y, twice.x) + (hash(spot + ivec2(350, 0)) - 0.5) * 0.45;
        vec2 along = vec2(cos(angle), sin(angle));
        vec2 away = position - middle;
        vec2 local = vec2(dot(away, along), dot(away, vec2(-along.y, along.x))) / (spacing * u_brush);
        if (abs(local.x) > 1.8 || abs(local.y) > 0.8) continue;
        float bristle = noise(vec2(local.x * 1.3 + high * 90.0, local.y * 9.0));
        float shape = length(vec2(max(abs(local.x) - 0.85, 0.0), local.y)) + (bristle - 0.5) * 0.26 * (0.4 + abs(local.x) * 0.6);
        float ink = clamp((0.56 - shape) * spacing * u_brush + 0.5, 0.0, 1.0);
        if (ink == 0.0) continue;
        vec3 paint = fieldAt(middle + along * local.x * spacing * 0.3, 0);
        paint *= 1.0 + (hash(spot + ivec2(0, 350)) - 0.5) * 0.14;
        // Ridges left by the hairs, and the paint pushed up along the upper edge.
        float ridge = noise(vec2(local.x * 2.0 + high * 30.0, local.y * 14.0)) - 0.5;
        float rim = smoothstep(0.2, 0.55, -local.y) - smoothstep(0.25, 0.55, local.y);
        paint = clamp(paint + u_relief * (ridge * 0.14 + rim * 0.075 + (bristle - 0.5) * 0.06), 0.0, 1.0);
        if (high > top) {
          next = top;
          second = first;
          top = high;
          first = vec4(paint, ink);
        } else {
          next = high;
          second = vec4(paint, ink);
        }
        // A stroke with a soft edge lets the ones below show.
      }
    }
    color = mix(color, second.rgb, second.a);
    color = mix(color, first.rgb, first.a);
  }
  float canvas = noise(position / max(1.0, u_unit * 0.0022)) - 0.5;
  return vec4(clamp(color + canvas * 0.05, 0.0, 1.0), alpha);
}`,
})
