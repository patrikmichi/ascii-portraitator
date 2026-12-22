import type { Mask } from '../../src/engine'

type Color = [number, number, number]

const smooth = (from: number, to: number, value: number): number => {
  const t = Math.max(0, Math.min(1, (value - from) / (to - from)))
  return t * t * (3 - 2 * t)
}
/** 1 inside an ellipse, 0 outside, with an edge `soft` wide in units of its radius. */
const oval = (u: number, v: number, cx: number, cy: number, rx: number, ry: number, soft = 0.05): number =>
  1 - smooth(1 - soft, 1 + soft, Math.hypot((u - cx) / rx, (v - cy) / ry))
const mix = (a: Color, b: Color, t: number): Color => [0, 1, 2].map((i) => a[i]! + (b[i]! - a[i]!) * t) as Color
const shade = (color: Color, light: number): Color => color.map((channel) => Math.min(255, channel * light)) as Color

/**
 * A drawn head and shoulders, lit from the upper left, with a soft-edged mask. Its shapes are
 * smooth, so that different ways of scaling a photo down agree on it, and it is computed, so
 * every machine gets the same pixels.
 */
export function portrait(width = 600, height = 750) {
  const data = new Uint8ClampedArray(width * height * 4)
  const mask: Mask = { width, height, data: new Uint8Array(width * height) }
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const u = x / width
      const v = y / height
      const skin: Color = [226, 172, 138]
      const hair: Color = [66, 42, 34]
      let color: Color = mix([62, 92, 128], [176, 152, 128], smooth(0, 1, (u + v) / 2))

      const hairBack = oval(u, v, 0.5, 0.385, 0.3, 0.31, 0.04)
      const shoulders = oval(u, v, 0.5, 1.07, 0.47, 0.37, 0.015)
      const neck = (1 - smooth(0.095, 0.105, Math.abs(u - 0.5))) * smooth(0.55, 0.58, v) * (1 - smooth(0.78, 0.8, v))
      const face = oval(u, v, 0.5, 0.43, 0.215, 0.255, 0.025)
      const light = (cx: number, cy: number) => 1.2 - 0.62 * smooth(0, 0.75, Math.hypot(u - cx, (v - cy) * 1.1))

      color = mix(color, shade(hair, light(0.3, 0.15) * (1 + 0.22 * Math.sin((u + 0.25 * v) * 95))), hairBack)
      color = mix(color, shade(skin, 0.72 * light(0.35, 0.55)), neck)
      const fold = 1 + 0.16 * Math.sin(u * 44 + 9 * v * v) * smooth(0.8, 0.95, v)
      color = mix(color, shade([86, 112, 164], light(0.3, 0.72) * fold), shoulders)
      color = mix(color, [236, 232, 226], oval(u, v, 0.5, 0.78, 0.105, 0.045, 0.06) * shoulders)
      color = mix(color, shade(skin, 0.7 * light(0.35, 0.55)), oval(u, v, 0.5, 0.765, 0.08, 0.035, 0.08))

      if (face > 0) {
        let tone = shade(skin, light(0.38, 0.33))
        for (const side of [-1, 1]) {
          const cx = 0.5 + side * 0.087
          tone = mix(tone, shade(tone, 0.72), oval(u, v, cx, 0.4, 0.062, 0.036, 0.4))
          tone = mix(tone, [232, 226, 220], oval(u, v, cx, 0.408, 0.04, 0.017, 0.12))
          tone = mix(tone, [70, 48, 40], oval(u, v, cx, 0.409, 0.019, 0.016, 0.12))
          tone = mix(tone, [20, 14, 16], oval(u, v, cx, 0.409, 0.008, 0.007, 0.2))
          tone = mix(tone, [250, 248, 244], oval(u, v, cx - 0.008, 0.403, 0.005, 0.004, 0.3))
          tone = mix(tone, shade(hair, 0.9), oval(u, v, cx, 0.366 + 0.008 * ((u - cx) / 0.06) ** 2, 0.057, 0.011, 0.25))
          tone = mix(tone, [214, 130, 118], 0.35 * oval(u, v, cx + side * 0.02, 0.49, 0.055, 0.035, 0.8))
        }
        tone = mix(tone, shade(tone, 0.76), oval(u, v, 0.528, 0.465, 0.018, 0.062, 0.6))
        tone = mix(tone, shade(tone, 1.14), oval(u, v, 0.487, 0.455, 0.016, 0.06, 0.6))
        tone = mix(tone, shade(tone, 0.68), oval(u, v, 0.5, 0.515, 0.042, 0.012, 0.35))
        tone = mix(tone, [164, 74, 76], oval(u, v, 0.5, 0.566, 0.077, 0.02, 0.15))
        tone = mix(tone, [196, 108, 104], oval(u, v, 0.5, 0.578, 0.056, 0.012, 0.25))
        tone = mix(tone, [96, 40, 46], oval(u, v, 0.5, 0.566, 0.07, 0.004, 0.4))
        color = mix(color, tone, face)
      }
      // The fringe falls across the forehead to one side.
      const fringe = oval(u, v, 0.43, 0.215, 0.22, 0.1, 0.06)
      color = mix(color, shade(hair, light(0.3, 0.15) * (1.05 + 0.2 * Math.sin((u - 0.6 * v) * 110))), fringe * hairBack)

      const i = y * width + x
      data.set([...color, 255], i * 4)
      mask.data[i] = Math.round(255 * Math.min(1, hairBack + shoulders + neck + face))
    }
  }
  return { image: { width, height, data }, mask }
}
