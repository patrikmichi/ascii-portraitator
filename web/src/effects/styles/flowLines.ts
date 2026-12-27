import { hash, type StyleEffect } from '../../engine'
import { columnsParam, invertParam, ratioParam, style } from './common'
import { blurred, directions, fields, fineGrid, plate, plateCells } from './field'

/** Cells between two lines. */
const apart = 6

/**
 * Lines that follow the directions and keep their distance from each other, as the distance of
 * every cell to the nearest of them, in parts of the space between two lines.
 */
function streamlines(cos: Float32Array, sin: Float32Array, columns: number, seed: number): Float32Array {
  const rows = cos.length / columns
  const near = new Float32Array(cos.length).fill(1)
  const taken = (x: number, y: number) => near[Math.floor(y) * columns + Math.floor(x)]! < 0.65
  const mark = ([ax, ay]: readonly number[], [bx, by]: readonly number[]) => {
    const alongX = bx! - ax!
    const alongY = by! - ay!
    const squared = alongX ** 2 + alongY ** 2 || 1
    for (let row = Math.max(0, Math.floor(ay!) - apart); row <= Math.min(rows - 1, Math.floor(ay!) + apart); row++) {
      for (let col = Math.max(0, Math.floor(ax!) - apart); col <= Math.min(columns - 1, Math.floor(ax!) + apart); col++) {
        const px = col + 0.5 - ax!
        const py = row + 0.5 - ay!
        const t = Math.max(0, Math.min(1, (px * alongX + py * alongY) / squared))
        const dx = px - alongX * t
        const dy = py - alongY * t
        const cell = row * columns + col
        // Most cells are clearly farther than what they hold, which needs no exact distance.
        const held = near[cell]! * apart
        if (dx * dx + dy * dy > held * held * 1.000001) continue
        near[cell] = Math.min(near[cell]!, Math.hypot(dx, dy) / apart)
      }
    }
  }
  const trace = (x: number, y: number, heading: number): [number, number][] => {
    const points: [number, number][] = [[x, y]]
    let last = [0, 0]
    for (let step = 0; step < 80; step++) {
      const cell = Math.floor(y) * columns + Math.floor(x)
      const angle = 0.5 * Math.atan2(sin[cell]!, cos[cell]!)
      let dx = Math.cos(angle) * heading
      let dy = Math.sin(angle) * heading
      if (dx * last[0]! + dy * last[1]! < 0) [dx, dy] = [-dx, -dy]
      last = [dx, dy]
      x += dx
      y += dy
      if (x < 0 || y < 0 || x >= columns || y >= rows || taken(x, y)) break
      points.push([x, y])
    }
    return points
  }
  // Starts are spread over the image in an order set by the seed.
  const gap = apart * 0.8
  const starts: [number, number, number][] = []
  for (let gy = 0; gy * gap < rows; gy++) {
    for (let gx = 0; gx * gap < columns; gx++) starts.push([hash(seed, gx, gy), gx * gap, gy * gap])
  }
  starts.sort((a, b) => a[0] - b[0])
  for (const [order, x, y] of starts) {
    const [sx, sy] = [Math.min(columns - 1, x + order), Math.min(rows - 1, y + order)]
    if (taken(sx, sy)) continue
    const line = [...trace(sx, sy, -1).reverse(), ...trace(sx, sy, 1).slice(1)]
    for (let i = 1; i < line.length; i++) mark(line[i - 1]!, line[i]!)
    if (line.length === 1) mark(line[0]!, line[0]!)
  }
  return near
}

export const flowLines: StyleEffect = style({
  id: 'flow-lines',
  label: 'Flow lines',
  params: [columnsParam(80), ratioParam('weight', 'Line weight', 1, 0.6, 1.5), ratioParam('wash', 'Color between lines', 0, 0, 1), invertParam],
  planes: 2,
  grid: ({ columns }, aspect) => fineGrid(columns as number, aspect, apart),
  cells: (context) => {
    const sheet = plate(context)
    const { columns, cover } = sheet
    const [cos, sin] = directions(blurred(sheet.light, cover, columns, 3), cover, columns, apart * 2, 0.35)
    const near = streamlines(cos, sin, columns, context.seed)
    return plateCells(sheet, blurred(sheet.tone, cover, columns, 2), sheet.color, (cell) => [
      Math.round(near[cell]! * 255),
      0,
      0,
    ])
  },
  shader: `${fields}
uniform float u_weight;
uniform float u_wash;

vec4 effect(vec2 position) {
  float alpha = subjectAt(position);
  if (alpha == 0.0) return vec4(0.0);
  float pitch = cellSize().x * ${apart}.0;
  float strength = smoothstep(0.14, 0.92, toneAt(position));
  float half_ = pitch * min(0.46, (0.03 + 0.42 * strength) * u_weight);
  float ink = clamp(half_ - fieldAt(position, 1).r * pitch + 0.5, 0.0, 1.0);
  return vec4(fieldAt(position, 0), (ink + (1.0 - ink) * u_wash * 0.6) * alpha);
}`,
})
