import { createCellGrid, hash, highest, setCell, type Rgb, type StyleEffect } from '../../engine'
import { columnsParam, invertParam, ratioParam, squareGrid, style, uncut } from './common'
import { colorAt, fields, gradient, plate, samplesAcross } from './field'

/** Samples across a pane, at most. */
const finest = 8

export const stainedGlass: StyleEffect = style({
  id: 'stained-glass',
  label: 'Stained glass',
  solid: true,
  params: [columnsParam(44), ratioParam('lead', 'Lead width', 0.11, 0.04, 0.25), ratioParam('glow', 'Light through', 0.6, 0, 1), invertParam],
  planes: 2,
  grid: ({ columns }, aspect) => squareGrid(columns as number, aspect),
  // One pane to a cell. Its middle is moved away from edges of the photo, so that the lead tends
  // to run along them, and it takes the color of what it covers.
  cells: (context) => {
    const { columns, rows, seed, sample } = context
    const fine = samplesAcross(columns, rows, finest)
    const [wide, tall] = [columns * fine, rows * fine]
    const painter = uncut(context.painter)
    const sheet = plate({ ...context, painter, columns: wide, rows: tall, sample: () => sample(wide, tall) })
    // Where each pane's middle is within its cell, across and down.
    const middles = new Float64Array(columns * rows * 2)
    for (let row = 0; row < rows; row++) {
      for (let column = 0; column < columns; column++) {
        let best: [number, number] = [0.5, 0.5]
        let flattest = Infinity
        for (let choice = 0; choice < 5; choice++) {
          const at: [number, number] = [0.12 + 0.76 * hash(seed + choice, column, row), 0.12 + 0.76 * hash(seed + choice, row, column + 900)]
          const cell = Math.floor((row + at[1]) * fine) * wide + Math.floor((column + at[0]) * fine)
          const steep = Math.hypot(...gradient(sheet.light, wide, cell)) + choice * 0.002
          if (steep < flattest) [flattest, best] = [steep, at]
        }
        middles.set(best, (row * columns + column) * 2)
      }
    }
    const sums = new Float64Array(columns * rows * 4)
    const tones = new Float64Array(columns * rows)
    for (let y = 0; y < tall; y++) {
      for (let x = 0; x < wide; x++) {
        if (!sheet.cover[y * wide + x]) continue
        const px = (x + 0.5) / fine
        const py = (y + 0.5) / fine
        let pane = -1
        let nearest = Infinity
        for (let row = Math.max(0, Math.floor(py) - 1); row <= Math.min(rows - 1, Math.floor(py) + 1); row++) {
          for (let column = Math.max(0, Math.floor(px) - 1); column <= Math.min(columns - 1, Math.floor(px) + 1); column++) {
            const at = row * columns + column
            const distance = (column + middles[at * 2]! - px) ** 2 + (row + middles[at * 2 + 1]! - py) ** 2
            if (distance < nearest) {
              nearest = distance
              pane = at
            }
          }
        }
        for (let c = 0; c < 3; c++) sums[pane * 4 + c]! += sheet.color[(y * wide + x) * 3 + c]!
        sums[pane * 4 + 3]!++
        tones[pane]! += sheet.tone[y * wide + x]!
      }
    }
    const asked = tones.map((sum, pane) => (sums[pane * 4 + 3] ? sum / sums[pane * 4 + 3]! : NaN))
    const kept = highest(asked, columns, context.painter.intensity?.coverage ?? 1)
    const grid = createCellGrid(columns, rows, [], 2)
    for (let pane = 0; pane < columns * rows; pane++) {
      const total = sums[pane * 4 + 3]!
      const mx = middles[pane * 2]!
      const my = middles[pane * 2 + 1]!
      const column = pane % columns
      const row = (pane - column) / columns
      const color: Rgb = total
        ? [0, 1, 2].map((c) => Math.round(sums[pane * 4 + c]! / total)) as [number, number, number]
        : colorAt(sheet.color, Math.floor((row + my) * fine) * wide + Math.floor((column + mx) * fine))
      setCell(grid, pane, 0, kept[pane] ? 255 : 0, color, [Math.round(mx * 255), Math.round(my * 255), 0])
    }
    return grid
  },
  shader: `${fields}
uniform float u_lead;
uniform float u_glow;

vec2 middleOf(ivec2 cell) {
  return (vec2(cell) + cellColor(cell, 1).rg) * cellSize();
}
vec4 effect(vec2 position) {
  float alpha = subjectAt(position);
  if (alpha == 0.0) return vec4(0.0);
  ivec2 home = cellAt(position);
  ivec2 pane = home;
  vec2 own = middleOf(home);
  float nearest = 1e12;
  for (int dy = -1; dy <= 1; dy++) {
    for (int dx = -1; dx <= 1; dx++) {
      if (!inGrid(home + ivec2(dx, dy))) continue;
      vec2 middle = middleOf(home + ivec2(dx, dy));
      float squared = dot(position - middle, position - middle);
      if (squared < nearest) {
        nearest = squared;
        pane = home + ivec2(dx, dy);
        own = middle;
      }
    }
  }
  if (leftOut(pane)) return vec4(0.0);
  // Distance to the closest border of the pane.
  float border = 1e6;
  for (int dy = -2; dy <= 2; dy++) {
    for (int dx = -2; dx <= 2; dx++) {
      if ((dx == 0 && dy == 0) || !inGrid(pane + ivec2(dx, dy))) continue;
      vec2 middle = middleOf(pane + ivec2(dx, dy));
      vec2 between = middle - own;
      border = min(border, dot((own + middle) * 0.5 - position, normalize(between)));
    }
  }
  float size = cellSize().x;
  float half_ = u_lead * size * 0.5;
  float lead = clamp(half_ - border + 0.5, 0.0, 1.0);
  vec3 color = cellColor(clamp(pane, ivec2(0), u_grid - 1), 0);
  float grey = dot(color, vec3(0.2126, 0.7152, 0.0722));
  color = clamp(mix(vec3(grey), color, 1.35), 0.0, 1.0);
  // Hand-made glass is uneven, and brightest away from its lead.
  float ripple = noise((position + hash(pane) * 500.0) / (size * 0.28)) - 0.5;
  float open = smoothstep(half_, size * 0.6, border);
  color *= 1.0 + u_glow * (ripple * 0.3 + open * 0.28 - 0.1);
  vec3 metal = vec3(0.075, 0.065, 0.085) + 0.16 * clamp(1.0 - abs(border - half_ * 0.55) / max(half_ * 0.4, 1.0), 0.0, 1.0);
  return vec4(clamp(mix(color, metal, lead), 0.0, 1.0), alpha);
}`,
})
