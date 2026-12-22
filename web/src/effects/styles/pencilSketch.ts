import { blend, type Rgb, type StyleEffect } from '../../engine'
import { columnsParam, invertParam, level, ratioParam, style } from './common'
import { blurred, colorAt, creases, fields, fineGrid, paletteEnds, plate, plateCells } from './field'

const paper: Rgb = [243, 239, 230]
const graphite: Rgb = [38, 38, 46]

export const pencilSketch: StyleEffect = style({
  id: 'pencil-sketch',
  label: 'Pencil sketch',
  params: [columnsParam(150), ratioParam('contour', 'Outlines', 0.75, 0, 1), ratioParam('shading', 'Shading', 0.65, 0, 1), invertParam],
  planes: 3,
  grid: ({ columns }, aspect) => fineGrid(columns as number, aspect, 4, 800),
  // The first plane holds the color of the pencil, the second the lines of the photo and the
  // third the paper. In the recipe's own palette these are its two ends.
  cells: (context) => {
    const sheet = plate(context)
    const { columns, cover } = sheet
    const radius = Math.max(2, Math.round(columns / 150))
    const line = creases(sheet.light, cover, columns, radius)
    const ends = paletteEnds(context.painter)
    const dark = sheet.light.map((each) => (context.params.invert === true ? each : 1 - each))
    const pencil = new Float32Array(sheet.color.length)
    for (let cell = 0; cell < cover.length; cell++) {
      pencil.set(ends ? ends.dark : blend(graphite, colorAt(sheet.color, cell), 0.3), cell * 3)
    }
    return plateCells(
      sheet,
      blurred(dark, cover, columns, 1),
      pencil,
      (cell) => [level(line[cell]!), 0, 0],
      () => ends?.light ?? paper,
    )
  },
  // Long loose strokes in up to three directions build the shadows, and lines draw the features.
  shader: `${fields}
uniform float u_columns;
uniform float u_contour;
uniform float u_shading;

float hatching(vec2 position, float angle, float pitch, float amount, float layer) {
  if (amount <= 0.0) return 0.0;
  vec2 at = mat2(cos(angle), -sin(angle), sin(angle), cos(angle)) * position / pitch;
  // The hand wavers, and lifts the pencil now and then.
  at.y += (noise(vec2(at.x / 7.0, layer * 19.0)) - 0.5) * 1.3;
  float row = floor(at.y);
  float lift = noise(vec2(at.x / 9.0 + hash(ivec2(int(row), int(layer))) * 40.0, row + layer * 53.0));
  float press = smoothstep(0.18, 0.5, lift);
  float half_ = (0.1 + 0.2 * amount) * press;
  float away = abs(fract(at.y) - 0.5);
  return clamp((half_ - away) * pitch + 0.5, 0.0, 1.0) * (0.45 + 0.5 * amount);
}
vec4 effect(vec2 position) {
  float alpha = maskAt(position);
  if (alpha == 0.0) return vec4(0.0);
  float pitch = u_size.x / u_columns * 1.15;
  float amount = smoothstep(0.12, 0.92, toneAt(position)) * u_shading * 1.45;
  float ink = hatching(position, -0.75, pitch, min(1.0, amount * 1.4 - 0.12), 0.0);
  ink = 1.0 - (1.0 - ink) * (1.0 - hatching(position, 0.35, pitch * 1.07, min(1.0, amount * 1.8 - 0.75), 1.0));
  ink = 1.0 - (1.0 - ink) * (1.0 - hatching(position, 1.3, pitch * 0.93, min(1.0, amount * 2.4 - 1.65), 2.0));
  ink = 1.0 - (1.0 - ink) * (1.0 - min(1.0, amount) * amount * 0.22);
  vec2 shake = (vec2(noise(position / (pitch * 3.0)), noise(position / (pitch * 3.0) + 77.0)) - 0.5) * pitch * 0.9;
  float line = max(
    smoothstep(0.2, 0.75, fieldAt(position + shake, 1).r),
    0.55 * smoothstep(0.3, 0.9, fieldAt(position - shake * 1.6, 1).r)
  );
  float rim = max(1.0, u_unit * 0.0035);
  vec2 loose = position + shake;
  float around = min(min(maskAt(loose + vec2(rim, 0.0)), maskAt(loose - vec2(rim, 0.0))),
    min(maskAt(loose + vec2(0.0, rim)), maskAt(loose - vec2(0.0, rim))));
  line = max(line, clamp((0.6 - around) * 2.0, 0.0, 1.0));
  ink = max(ink, line * u_contour);
  // Graphite catches on the tooth of the paper.
  float tooth = noise(position / max(1.0, u_unit * 0.0019));
  ink *= 0.62 + 0.55 * smoothstep(0.15, 0.85, tooth);
  vec3 sheet = cellColor(cellAt(position), 2) * (0.97 + 0.03 * tooth);
  return vec4(mix(sheet, fieldAt(position, 0), min(1.0, ink)), alpha);
}`,
})
