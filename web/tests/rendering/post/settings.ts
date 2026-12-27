/** Settings for the effects that change nothing at their defaults. */
export const settings: Record<string, Record<string, unknown>> = {
  'color-filter': { grayscale: 1, tint: '#B07A45', tintStrength: 0.6 },
  levels: { black: 40, white: 215, midtones: 1.3 },
  curves: { rgb: [[0, 0], [64, 34], [192, 222], [255, 255]], blue: [[0, 40], [255, 215]] },
}
