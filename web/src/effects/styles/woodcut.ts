import type { StyleEffect } from '../../engine'
import { columnsParam, invertParam, level, ratioParam, style } from './common'
import { blurred, creases, directions, fields, fineGrid, plate, plateCells, signed } from './field'

export const woodcut: StyleEffect = style({
  id: 'woodcut',
  label: 'Woodcut',
  params: [columnsParam(84), ratioParam('weight', 'Cut width', 1, 0.6, 1.4), ratioParam('contour', 'Outlines', 0.7, 0, 1), invertParam],
  planes: 2,
  grid: ({ columns }, aspect) => fineGrid(columns as number, aspect, 7, 720),
  // The second plane holds the direction of the cuts, which follows the forms, and the lines of
  // the photo, which are left standing.
  cells: (context) => {
    const sheet = plate(context)
    const { columns, cover } = sheet
    const per = Math.max(1, Math.round(columns / (context.params.columns as number)))
    const [cos, sin] = directions(blurred(sheet.light, cover, columns, per * 2), cover, columns, per * 4)
    const line = creases(sheet.light, cover, columns, Math.max(2, per >> 1))
    const light = sheet.light.map((each) => (context.params.invert === true ? 1 - each : each))
    return plateCells(sheet, blurred(light, cover, columns, per >> 2), sheet.color, (cell) => [
      signed(cos[cell]!),
      signed(sin[cell]!),
      level(line[cell]!),
    ])
  },
  // The block is cut in grooves that follow the grain, thin in the shadows and wide in the
  // lights, so that dark areas stay black and light ones are cleared. Waves along the direction
  // at nearby spots add up to one set of grooves, which fork where the direction turns.
  shader: `${fields}
uniform float u_columns;
uniform float u_weight;
uniform float u_contour;

vec4 effect(vec2 position) {
  float alpha = maskAt(position);
  if (alpha == 0.0) return vec4(0.0);
  float pitch = u_size.x / u_columns;
  float spread = pitch * 2.2;
  ivec2 home = ivec2(floor(position / spread));
  vec2 wave = vec2(0.0);
  for (int dy = -1; dy <= 1; dy++) {
    for (int dx = -1; dx <= 1; dx++) {
      ivec2 spot = home + ivec2(dx, dy);
      vec2 jitter = vec2(hash(spot), hash(spot + ivec2(900, 0))) - 0.5;
      vec2 middle = (vec2(spot) + 0.5 + jitter * 0.6) * spread;
      vec2 away = position - middle;
      float near = exp(-2.2 * dot(away, away) / (spread * spread));
      vec2 twice = fieldAt(middle, 1).rg * 2.0 - 1.0;
      float angle = 0.5 * atan(twice.y, twice.x);
      // Every wave starts from one line through the image, so that neighbors agree.
      float phase = dot(position, vec2(-sin(angle), cos(angle))) - dot(middle, vec2(-sin(angle), cos(angle)));
      phase = phase / pitch + dot(middle, vec2(0.0, 1.0)) / pitch;
      wave += near * vec2(cos(phase * 6.2831853), sin(phase * 6.2831853));
    }
  }
  float across = abs(atan(wave.y, wave.x)) / 3.1415927;
  float light = smoothstep(0.1, 0.86, toneAt(position));
  float ragged = (noise(position / (pitch * 0.2)) - 0.5) * 0.1;
  float groove = clamp(light * u_weight + ragged, 0.0, 1.0);
  float carved = clamp((groove - across) * pitch * 0.5 + 0.5, 0.0, 1.0);
  carved = max(carved * smoothstep(0.03, 0.14, light), smoothstep(0.86, 0.98, light));
  carved *= 1.0 - u_contour * smoothstep(0.5, 0.85, fieldAt(position, 1).b);
  float rim = u_unit * 0.005 * u_contour;
  float around = min(min(maskAt(position + vec2(rim, 0.0)), maskAt(position - vec2(rim, 0.0))),
    min(maskAt(position + vec2(0.0, rim)), maskAt(position - vec2(0.0, rim))));
  carved *= mix(1.0, step(0.5, around), step(0.001, u_contour));
  vec3 color = fieldAt(position, 0);
  vec3 hue = color / max(0.1, max(color.r, max(color.g, color.b)));
  vec3 ink = vec3(0.07, 0.055, 0.075) + color * 0.1;
  vec3 paper = mix(vec3(0.95, 0.92, 0.84), hue, 0.4);
  return vec4(mix(ink, paper, carved), alpha);
}`,
})
