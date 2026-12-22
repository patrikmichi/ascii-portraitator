import type { AdjustEffect, Param, Pass } from '../../engine'
import { auto } from './auto'

/** An adjustment with one number, which leaves the photo alone at its default. */
function adjustment(
  id: string,
  label: string,
  range: { value: number; min: number; max: number; primary?: boolean },
  passes: readonly Pass[],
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

/** Half of a Gaussian blur, along one axis. Color counts by its alpha. */
const smear = (axis: string): Pass => ({
  reach: ({ blur }) => blur as number,
  shader: `
uniform float u_blur;
vec4 effect(vec2 position) {
  if (u_blur == 0.0) return pixel(position);
  vec4 sum = vec4(0.0);
  float total = 0.0;
  for (int i = -16; i <= 16; i++) {
    float weight = exp(-float(i * i) / 72.0);
    vec4 color = pixel(position + ${axis} * (float(i) / 16.0 * u_blur * u_unit));
    sum += vec4(color.rgb * color.a, color.a) * weight;
    total += weight;
  }
  return sum.a > 0.0 ? vec4(sum.rgb / sum.a, sum.a / total) : pixel(position);
}`,
})

const sharpenRadius = 0.002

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

/** Automatic exposure first, so that the others apply on top of it. */
export const adjustments: AdjustEffect[] = [
  auto,
  adjustment('brightness', 'Brightness', { value: 0, min: -1, max: 1, primary: true }, [
    each('u_brightness', '0.0', 'color.rgb + u_brightness * 0.5'),
  ]),
  adjustment('contrast', 'Contrast', { value: 0, min: -1, max: 1, primary: true }, [
    each('u_contrast', '0.0', '(color.rgb - 0.5) * (u_contrast > 0.0 ? 1.0 + 1.5 * u_contrast : 1.0 + u_contrast) + 0.5'),
  ]),
  adjustment('gamma', 'Gamma', { value: 1, min: 0.3, max: 3 }, [
    each('u_gamma', '1.0', 'pow(color.rgb, vec3(1.0 / u_gamma))'),
  ]),
  adjustment('saturation', 'Saturation', { value: 1, min: 0, max: 2 }, [
    each('u_saturation', '1.0', 'mix(vec3(dot(color.rgb, vec3(0.2126, 0.7152, 0.0722))), color.rgb, u_saturation)'),
  ]),
  adjustment('blur', 'Blur', { value: 0, min: 0, max: 0.02 }, [smear('vec2(1.0, 0.0)'), smear('vec2(0.0, 1.0)')]),
  adjustment('sharpen', 'Sharpen', { value: 0, min: 0, max: 2 }, [unsharp]),
]
