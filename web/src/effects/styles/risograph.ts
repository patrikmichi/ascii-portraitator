import { blend, clamp, luma, nth, type Rgb, type StyleEffect } from '../../engine'
import { columnsParam, invertParam, level, ratioParam, style } from './common'
import { colorAt, fields, fineGrid, plate, plateCells, type Plate } from './field'

const pink: Rgb = [255, 84, 112]

const chroma = (color: Rgb): number => Math.max(...color) - Math.min(...color)

/** The mean color of the `share` cells with the lowest key, earlier cells first among equals. */
function meanOfLowest(color: Float32Array, cells: Int32Array, key: (color: Rgb) => number, share: number): Rgb {
  const keys = Float64Array.from(cells, (cell) => key(colorAt(color, cell)))
  const bound = share <= cells.length ? nth(keys.slice(), share - 1) : Infinity
  const sum = [0, 0, 0]
  let total = 0
  const add = (i: number) => {
    colorAt(color, cells[i]!).forEach((channel, c) => (sum[c]! += channel))
    total++
  }
  for (let i = 0; i < keys.length; i++) if (keys[i]! < bound) add(i)
  for (let i = 0; i < keys.length && total < share; i++) if (keys[i] === bound) add(i)
  return sum.map((each) => Math.round(each / Math.max(1, total))) as [number, number, number]
}

/** The two drums: a deep ink from the picture's shadows and a bright one from its strongest colors. */
function inks({ color, cover }: Plate): [Rgb, Rgb] {
  const covered: number[] = []
  for (let cell = 0; cell < cover.length; cell++) if (cover[cell]) covered.push(cell)
  const cells = Int32Array.from(covered)
  const share = Math.max(1, cells.length >> 3)
  const deep = meanOfLowest(color, cells, luma, share)
  const vivid = meanOfLowest(color, cells, (each) => -chroma(each), share)
  const dark = blend(deep, [20, 70, 170], 0.55)
  const peak = Math.max(1, ...vivid)
  const bright = vivid.map((channel) => Math.round((channel * 255) / peak)) as [number, number, number]
  const apart = Math.abs(bright[0] - dark[0]) + Math.abs(bright[2] - dark[2])
  return [dark, apart < 160 ? pink : blend(bright, pink, 0.45)]
}

export const risograph: StyleEffect = style({
  id: 'risograph',
  label: 'Risograph',
  solid: true,
  params: [
    columnsParam(120),
    ratioParam('offset', 'Misregistration', 0.5, 0, 1),
    ratioParam('grain', 'Grain', 0.6, 0, 1),
    invertParam,
  ],
  planes: 3,
  grid: ({ columns }, aspect) => fineGrid(columns as number, aspect, 3),
  // The second plane holds how much of each ink a cell takes, the third one the inks.
  cells: (context) => {
    const sheet = plate(context)
    const drums = inks(sheet)
    return plateCells(
      sheet,
      sheet.tone,
      sheet.color,
      (cell) => {
        const [r, g] = colorAt(sheet.color, cell)
        const dark = 1 - sheet.light[cell]!
        const warm = clamp((r - g) / 90)
        const first = clamp((dark - 0.22) * 1.45 - warm * 0.18)
        const second = clamp(dark * 0.7 + warm * 0.75 - clamp(dark - 0.72) * 0.5)
        return [level(first), level(second), 0]
      },
      (cell) => drums[Math.min(1, cell % sheet.columns)]!,
    )
  },
  // Each ink is printed a little off its place, and lands unevenly.
  shader: `${fields}
uniform float u_offset;
uniform float u_grain;

vec4 effect(vec2 position) {
  float shift = u_offset * 0.008 * u_unit;
  vec2 slip[2] = vec2[](vec2(-0.8, -0.35) * shift, vec2(0.8, 0.45) * shift);
  float speck = max(1.0, u_unit * 0.0016);
  vec3 color = vec3(0.955, 0.935, 0.885);
  float alpha = 0.0;
  for (int drum = 0; drum < 2; drum++) {
    vec2 at = position - slip[drum];
    float here = maskAt(at);
    if (here == 0.0) continue;
    alpha = max(alpha, drawnAt(at));
    float amount = fieldAt(at, 1)[drum] * here;
    float grain = noise(position / speck + float(drum) * 137.0) * 0.75 + 0.25 * noise(position / (speck * 7.0));
    float speckled = smoothstep(grain - 0.12, grain + 0.12, amount * 1.1 - 0.05);
    float laid = mix(amount, speckled, u_grain) * (1.0 - 0.18 * u_grain * noise(position / (speck * 24.0) + float(drum) * 31.0));
    // A drum reads the picture off its place, so it lays ink for the marks kept there.
    color *= mix(vec3(1.0), cellColor(ivec2(drum, 0), 2), laid * 0.94 * keptAt(at));
  }
  return vec4(color, alpha);
}`,
})
