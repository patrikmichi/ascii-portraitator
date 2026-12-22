import type { Mask } from '../../src/engine'

const inside = (x: number, y: number, cx: number, cy: number, rx: number, ry: number) =>
  Math.hypot((x - cx) / rx, (y - cy) / ry)

/**
 * A head and shoulders on a shaded background, with fine texture in the hair and clothes and
 * a soft-edged mask. Computed, so every machine gets the same pixels.
 */
export function portrait(width = 600, height = 750) {
  const data = new Uint8ClampedArray(width * height * 4)
  const mask: Mask = { width, height, data: new Uint8Array(width * height) }
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const u = x / width
      const v = y / height
      const head = inside(u, v, 0.5, 0.4, 0.24, 0.27)
      const body = inside(u, v, 0.5, 1.02, 0.44, 0.33)
      let color = [40 + 90 * u, 70 + 60 * v, 130 - 50 * u]
      if (body < 1) color = (x + y) % 8 < 4 ? [60, 40, 90] : [110, 80, 150]
      if (head < 1) {
        const light = 1 - 0.55 * inside(u, v, 0.42, 0.34, 0.42, 0.5)
        color = [255 * light, 205 * light, 170 * light]
        if (v < 0.27) color = x % 6 < 3 ? [50, 30, 20] : [120, 80, 50]
        if (inside(u, v, 0.41, 0.37, 0.04, 0.018) < 1 || inside(u, v, 0.59, 0.37, 0.04, 0.018) < 1) color = [25, 20, 30]
        if (inside(u, v, 0.5, 0.53, 0.08, 0.022) < 1) color = [150, 40, 50]
      }
      const i = y * width + x
      data.set([...color, 255], i * 4)
      mask.data[i] = Math.round(255 * Math.max(0, Math.min(1, (1.02 - Math.min(head, body)) / 0.04)))
    }
  }
  return { image: { width, height, data }, mask }
}
