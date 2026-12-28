import type { Params, PostEffect } from '../../engine'
import { luminance } from './glsl'

/** Grades the picture's colors, whichever color mode drew them. Each step is skipped at its default. */
export const colorFilter: PostEffect = {
  kind: 'post',
  id: 'color-filter',
  label: 'Color filter',
  params: [
    { id: 'saturation', label: 'Saturation', type: 'number', default: 1, min: 0, max: 2, primary: true },
    { id: 'vibrance', label: 'Vibrance', type: 'number', default: 0, min: -1, max: 1, primary: true },
    { id: 'hue', label: 'Hue', type: 'number', default: 0, min: -180, max: 180, step: 1, primary: true },
    { id: 'grayscale', label: 'Grayscale', type: 'number', default: 0, min: 0, max: 1, primary: true },
    { id: 'tint', label: 'Tint', type: 'color', default: '#E8923A', primary: true },
    { id: 'tintStrength', label: 'Tint strength', type: 'number', default: 0, min: 0, max: 1, primary: true },
    { id: 'contrast', label: 'Contrast', type: 'number', default: 0, min: -1, max: 1 },
    { id: 'fade', label: 'Fade', type: 'number', default: 0, min: 0, max: 1 },
  ],
  passes: [
    {
      shader: `${luminance}
uniform float u_saturation;
uniform float u_vibrance;
uniform float u_hue;
uniform float u_grayscale;
uniform vec3 u_tint;
uniform float u_tintStrength;
uniform float u_contrast;
uniform float u_fade;
// The hue and saturation of one color with the lightness of another, brought back into range
// around that lightness.
vec3 relit(vec3 color, float light) {
  color += light - luminance(color);
  float low = min(color.r, min(color.g, color.b));
  float high = max(color.r, max(color.g, color.b));
  // Once, by whichever side is further out, or the color would fade twice.
  float fit = 1.0;
  if (low < 0.0) fit = light / (light - low);
  if (high > 1.0) fit = min(fit, (1.0 - light) / (high - light));
  return fit < 1.0 ? light + (color - light) * fit : color;
}
vec4 effect(vec2 position) {
  vec4 color = pixel(position);
  vec3 rgb = color.rgb;
  if (u_hue != 0.0) {
    // A turn about the gray axis. Colors it takes out of range lose chroma, not lightness.
    float c = cos(radians(u_hue));
    float s = sin(radians(u_hue));
    mat3 turn = mat3(
      0.213 + 0.787 * c - 0.213 * s, 0.213 - 0.213 * c + 0.143 * s, 0.213 - 0.213 * c - 0.787 * s,
      0.715 - 0.715 * c - 0.715 * s, 0.715 + 0.285 * c + 0.140 * s, 0.715 - 0.715 * c + 0.715 * s,
      0.072 - 0.072 * c + 0.928 * s, 0.072 - 0.072 * c - 0.283 * s, 0.072 + 0.928 * c + 0.072 * s
    );
    rgb = relit(turn * rgb, luminance(rgb));
  }
  if (u_saturation != 1.0) rgb = clamp(mix(vec3(luminance(rgb)), rgb, u_saturation), 0.0, 1.0);
  if (u_vibrance != 0.0) {
    // Muted colors move the most, so that skin does not turn orange.
    float chroma = max(rgb.r, max(rgb.g, rgb.b)) - min(rgb.r, min(rgb.g, rgb.b));
    rgb = clamp(mix(vec3(luminance(rgb)), rgb, 1.0 + u_vibrance * (1.0 - chroma)), 0.0, 1.0);
  }
  if (u_grayscale != 0.0) rgb = mix(rgb, vec3(luminance(rgb)), u_grayscale);
  if (u_contrast != 0.0) {
    float gain = u_contrast > 0.0 ? 1.0 + u_contrast : 1.0 + 0.6 * u_contrast;
    rgb = clamp((rgb - 0.5) * gain + 0.5, 0.0, 1.0);
  }
  if (u_tintStrength != 0.0) rgb = mix(rgb, relit(u_tint, luminance(rgb)), u_tintStrength);
  // Film that has faded: blacks lift and whites dull.
  if (u_fade != 0.0) rgb = rgb * (1.0 - 0.32 * u_fade) + 0.24 * u_fade;
  return vec4(rgb, color.a);
}`,
    },
  ],
}

const preset = (id: string, label: string, changes: Params) => ({
  id,
  label,
  params: { ...Object.fromEntries(colorFilter.params.map((param) => [param.id, param.default])), ...changes } as Params,
})

/** Named settings of the color filter. Each one sets every param. */
export const colorFilterPresets: readonly { id: string; label: string; params: Params }[] = [
  preset('bw', 'B&W', { grayscale: 1, contrast: 0.1, fade: 0.08 }),
  preset('sepia', 'Sepia', { grayscale: 1, tint: '#B07A45', tintStrength: 0.6, contrast: 0.06, fade: 0.1 }),
  preset('warm', 'Warm', { tint: '#F0901E', tintStrength: 0.32, vibrance: 0.3 }),
  preset('cool', 'Cool', { tint: '#3F7FD0', tintStrength: 0.22, saturation: 0.95, contrast: 0.06 }),
  preset('vintage', 'Vintage', { saturation: 0.7, tint: '#C8A23C', tintStrength: 0.34, contrast: -0.04, fade: 0.3 }),
  preset('fade', 'Fade', { saturation: 0.7, contrast: -0.15, fade: 0.9 }),
  preset('cyber', 'Cyber', { hue: -10, saturation: 1.35, tint: '#7A55F5', tintStrength: 0.22, contrast: 0.18 }),
]
