import type { AdjustEffect, Param, Pass } from '../../engine'
import { auto } from './auto'

/** An adjustment with one number, which leaves the photo alone at its default. */
function adjustment(
  id: string,
  label: string,
  range: { value: number; min: number; max: number; primary?: boolean },
  passes: readonly Pass[] = [],
): AdjustEffect {
  const { value, min, max, primary } = range
  const param: Param = { id, label, type: 'number', default: value, min, max, ...(primary && { primary }) }
  return { kind: 'adjust', id, label, params: [param], passes }
}

/** A change of each pixel's color, `color` in GLSL. */
const each = (uniform: string, neutral: string, change: string): Pass => ({
  shader: `
uniform float ${uniform};
vec4 effect(vec2 position) {
  vec4 color = pixel(position);
  if (${uniform} == ${neutral}) return color;
  return vec4(clamp(${change}, 0.0, 1.0), color.a);
}`,
})

/**
 * Half of a Gaussian blur of `radius`, along one axis, skipped while `uniform` is 0. Color counts
 * by its alpha.
 */
const smear = (axis: string, uniform: string, radius: string): Pass => ({
  shader: `
uniform float ${uniform};
vec4 effect(vec2 position) {
  if (${uniform} == 0.0) return pixel(position);
  vec4 sum = vec4(0.0);
  float total = 0.0;
  for (int i = -16; i <= 16; i++) {
    float weight = exp(-float(i * i) / 72.0);
    vec4 color = pixel(position + ${axis} * (float(i) / 16.0 * ${radius} * u_unit));
    sum += vec4(color.rgb * color.a, color.a) * weight;
    total += weight;
  }
  return sum.a > 0.0 ? vec4(sum.rgb / sum.a, sum.a / total) : pixel(position);
}`,
})

/** Grain between the pixels of the frame, in steps of this size. */
const grainStep = 0.0015

/**
 * Averages each pixel with those around it that are close to it in color, so that grain goes and
 * edges stay.
 */
const denoise: Pass = {
  shader: `
uniform float u_noise;
vec4 effect(vec2 position) {
  vec4 color = pixel(position);
  if (u_noise == 0.0) return color;
  float apart = max(1.0, ${grainStep} * u_unit);
  float tolerance = 0.03 + 0.17 * u_noise;
  vec3 sum = vec3(0.0);
  float total = 0.0;
  for (int y = -3; y <= 3; y++) {
    for (int x = -3; x <= 3; x++) {
      vec4 near = pixel(position + vec2(x, y) * apart);
      vec3 off = near.rgb - color.rgb;
      float weight = near.a * exp(-float(x * x + y * y) / 8.0 - dot(off, off) / (2.0 * tolerance * tolerance));
      sum += near.rgb * weight;
      total += weight;
    }
  }
  return total > 0.0 ? vec4(mix(color.rgb, sum / total, min(1.0, 2.0 * u_noise)), color.a) : color;
}`,
}

/** How far around a pixel clarity looks for the tone to set it against. */
const clarityRadius = '0.03'

/** Pushes each pixel away from the tone around it, or towards it. */
const localContrast: Pass = {
  shader: `
uniform float u_clarity;
vec4 effect(vec2 position) {
  vec4 color = sourcePixel(position);
  if (u_clarity == 0.0) return color;
  float local = dot(color.rgb - pixel(position).rgb, vec3(0.2126, 0.7152, 0.0722));
  return vec4(clamp(color.rgb + local * u_clarity * (u_clarity > 0.0 ? 1.5 : 0.8), 0.0, 1.0), color.a);
}`,
}

const sharpenRadius = 0.006

/** Adds back what a small blur takes away. */
const unsharp: Pass = {
  reach: () => sharpenRadius,
  shader: `
uniform float u_sharpen;
vec4 effect(vec2 position) {
  vec4 color = pixel(position);
  if (u_sharpen == 0.0) return color;
  float radius = max(1.0, ${sharpenRadius} * u_unit);
  vec4 sum = vec4(0.0);
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec4 near = pixel(position + vec2(x, y) * radius);
      sum += vec4(near.rgb * near.a, near.a);
    }
  }
  if (sum.a == 0.0) return color;
  return vec4(clamp(color.rgb + (color.rgb - sum.rgb / sum.a) * u_sharpen, 0.0, 1.0), color.a);
}`,
}

/** A change of the light, which the adjustments of light after it see whole. */
const light = (effect: AdjustEffect, tone: string): AdjustEffect => ({ ...effect, light: true, tone })

/** A change of each pixel's brightness, `weight` in GLSL from `light`. The color differences stay. */
const toneCurve = (uniform: string, weight: string): string =>
  `color.rgb += ${uniform} * 0.25 * ${weight.replaceAll('light', 'dot(color.rgb, vec3(0.2126, 0.7152, 0.0722))')};`

/**
 * Noise first, before anything makes it stronger. Then the light of the photo, from the whole to
 * its ends, and the tone curve on what that gives. Clarity works on the tones as graded, and blur
 * and sharpen on the picture as it will be.
 */
export const adjustments: AdjustEffect[] = [
  adjustment('noise', 'Noise reduction', { value: 0, min: 0, max: 1 }, [denoise]),
  auto,
  // In stops of light, which an image holds raised to the power of 1 / 2.2.
  light(
    adjustment('exposure', 'Exposure', { value: 0, min: -2, max: 2, primary: true }),
    'color.rgb *= pow(2.0, u_exposure / 2.2);',
  ),
  light(
    adjustment('highlights', 'Highlights', { value: 0, min: -1, max: 1 }),
    toneCurve('u_highlights', 'smoothstep(0.4, 1.0, light)'),
  ),
  light(
    adjustment('shadows', 'Shadows', { value: 0, min: -1, max: 1 }),
    toneCurve('u_shadows', '(1.0 - smoothstep(0.0, 0.6, light))'),
  ),
  adjustment('brightness', 'Brightness', { value: 0, min: -1, max: 1, primary: true }, [
    each('u_brightness', '0.0', 'color.rgb + u_brightness * 0.5'),
  ]),
  adjustment('contrast', 'Contrast', { value: 0, min: -1, max: 1, primary: true }, [
    each('u_contrast', '0.0', '(color.rgb - 0.5) * (u_contrast > 0.0 ? 1.0 + 1.5 * u_contrast : 1.0 + u_contrast) + 0.5'),
  ]),
  adjustment('gamma', 'Gamma', { value: 1, min: 0.3, max: 3 }, [
    each('u_gamma', '1.0', 'pow(color.rgb, vec3(1.0 / u_gamma))'),
  ]),
  adjustment('clarity', 'Clarity', { value: 0, min: -1, max: 1 }, [
    smear('vec2(1.0, 0.0)', 'u_clarity', clarityRadius),
    smear('vec2(0.0, 1.0)', 'u_clarity', clarityRadius),
    localContrast,
  ]),
  adjustment('saturation', 'Saturation', { value: 1, min: 0, max: 2 }, [
    each('u_saturation', '1.0', 'mix(vec3(dot(color.rgb, vec3(0.2126, 0.7152, 0.0722))), color.rgb, u_saturation)'),
  ]),
  adjustment('blur', 'Blur', { value: 0, min: 0, max: 0.02 }, [
    smear('vec2(1.0, 0.0)', 'u_blur', 'u_blur'),
    smear('vec2(0.0, 1.0)', 'u_blur', 'u_blur'),
  ]),
  adjustment('sharpen', 'Sharpen', { value: 0, min: 0, max: 2 }, [unsharp]),
]
