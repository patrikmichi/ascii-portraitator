import { clamp, luma, type AdjustEffect, type Bitmap } from '../../engine'

/** Where the median brightness of the subject goes. */
const middle = 0.45
const mostGain = 3

interface Levels {
  black: number
  gain: number
}

const measured = new WeakMap<Bitmap, Levels>()

/**
 * The black point and gain that put the darkest tones at black and the median at middle
 * brightness. Pixels count by their alpha, which the mask has set, so only the subject is
 * measured. Both follow the exposure of the photo, and the median holds when highlights clip.
 * In a photo with little contrast the black point stays far enough below the median for the
 * gain to lift the median to the middle.
 */
export function autoLevels(frame: Bitmap): Levels {
  const known = measured.get(frame)
  if (known) return known
  const histogram = new Float64Array(256)
  const { data } = frame
  let total = 0
  for (let i = 0; i < data.length; i += 4) {
    const alpha = data[i + 3]!
    if (!alpha) continue
    const bin = Math.round(luma([data[i]!, data[i + 1]!, data[i + 2]!]) * 255)
    histogram[bin] = histogram[bin]! + alpha
    total += alpha
  }
  const percentile = (share: number): number => {
    let sum = 0
    let bin = 0
    while (bin < 255 && (sum += histogram[bin]!) < total * share) bin++
    return bin / 255
  }
  const median = percentile(0.5)
  const black = total ? clamp(Math.min(percentile(0.02), median - middle / mostGain)) : 0
  const gain = total ? Math.min(mostGain, Math.max(0.4, middle / (median - black))) : 1
  const levels = { black, gain }
  measured.set(frame, levels)
  return levels
}

export const auto: AdjustEffect = {
  kind: 'adjust',
  id: 'auto',
  label: 'Automatic exposure',
  params: [{ id: 'auto', label: 'Automatic exposure and contrast', type: 'boolean', default: true, primary: true }],
  passes: [
    {
      uniforms: ({ frame }) => {
        const { black, gain } = autoLevels(frame)
        return { u_black: black, u_gain: gain }
      },
      // Highlights bend towards white instead of clipping.
      shader: `
uniform float u_auto;
uniform float u_black;
uniform float u_gain;
vec4 effect(vec2 position) {
  vec4 color = pixel(position);
  if (u_auto == 0.0) return color;
  vec3 lifted = max(color.rgb - u_black, 0.0) * u_gain;
  vec3 shoulder = 0.7 + 0.3 * (1.0 - exp(-(lifted - 0.7) / 0.3));
  return vec4(mix(lifted, shoulder, step(0.7, lifted)), color.a);
}`,
    },
  ],
}
