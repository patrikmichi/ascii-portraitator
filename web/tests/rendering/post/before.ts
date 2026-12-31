/**
 * The effects with a place as they were before they had one, against which the present ones are
 * compared: a recipe without the newer settings must draw exactly what these draw.
 */
import { linear, noise } from '../../../src/effects/post/glsl'
import type { PostEffect } from '../../../src/engine'

/** Light spilling out of the bright parts, gathered from the small copy of the image. */
export const bloom: PostEffect = {
  kind: 'post',
  id: 'bloom',
  label: 'Bloom',
  spills: ({ strength }) => (strength as number) > 0,
  params: [
    { id: 'strength', label: 'Strength', type: 'number', default: 0.5, min: 0, max: 1, primary: true },
    { id: 'radius', label: 'Radius', type: 'number', default: 0.018, min: 0.004, max: 0.05, primary: true },
    { id: 'threshold', label: 'Threshold', type: 'number', default: 0.6, min: 0, max: 0.9, primary: true },
  ],
  passes: [
    {
      reduced: true,
      shader: `
uniform float u_strength;
uniform float u_radius;
uniform float u_threshold;
vec4 effect(vec2 position) {
  vec4 color = pixel(position);
  if (u_strength == 0.0) return color;
  vec3 sum = vec3(0.0);
  float total = 0.0;
  // A spiral covers the disc evenly.
  for (int i = 0; i < 64; i++) {
    float share = (float(i) + 0.5) / 64.0;
    float angle = float(i) * 2.399963;
    vec2 offset = vec2(cos(angle), sin(angle)) * sqrt(share) * u_radius * u_unit;
    vec4 near = reducedPixel(position + offset);
    float light = dot(near.rgb, vec3(0.2126, 0.7152, 0.0722));
    float weight = exp(-2.5 * share);
    sum += near.rgb * near.a * smoothstep(u_threshold, u_threshold + 0.3, light) * weight;
    total += weight;
  }
  vec3 glow = min(sum / total * u_strength * 1.8, 1.0);
  // Light is added on top. Where the image is clear, it is as opaque as it is bright.
  float alpha = 1.0 - (1.0 - color.a) * (1.0 - max(glow.r, max(glow.g, glow.b)));
  if (alpha <= 0.0) return vec4(0.0);
  return vec4((color.rgb * color.a * (1.0 - glow) + glow) / alpha, alpha);
}`,
    },
  ],
}

export const vignette: PostEffect = {
  kind: 'post',
  id: 'vignette',
  label: 'Vignette',
  params: [
    { id: 'amount', label: 'Amount', type: 'number', default: 0.6, min: 0, max: 1, primary: true },
    { id: 'clear', label: 'Clear area', type: 'number', default: 0.35, min: 0, max: 0.9, primary: true },
    { id: 'color', label: 'Color', type: 'color', default: '#000000', primary: true },
  ],
  passes: [
    {
      shader: `
uniform float u_amount;
uniform float u_clear;
uniform vec3 u_color;
vec4 effect(vec2 position) {
  vec4 color = pixel(position);
  // 0 in the middle, 1 in the corners.
  float away = length(position / u_size - 0.5) * 1.4142;
  return vec4(mix(color.rgb, u_color, smoothstep(u_clear, 1.0, away) * u_amount), color.a);
}`,
    },
  ],
}

/** A rush toward the face: sharp in the middle, streaked toward the edges. */
export const zoomBlur: PostEffect = {
  kind: 'post',
  moves: true,
  id: 'zoom-blur',
  label: 'Zoom blur',
  params: [
    { id: 'amount', label: 'Amount', type: 'number', default: 0.07, min: 0, max: 0.12, primary: true },
    { id: 'clear', label: 'Clear area', type: 'number', default: 0.16, min: 0, max: 0.5, primary: true },
  ],
  passes: [
    {
      reach: ({ amount }) => amount as number,
      shader: `${linear}
uniform float u_amount;
uniform float u_clear;
vec4 effect(vec2 position) {
  if (u_amount == 0.0) return pixel(position);
  vec2 away = position - u_size * vec2(0.5, 0.42);
  float strength = u_amount * smoothstep(u_clear, u_clear + 0.3, length(away) / u_unit);
  if (strength == 0.0) return pixel(position);
  vec4 sum = vec4(0.0);
  for (int i = 0; i < 32; i++) sum += between(position - away * strength * float(i) / 31.0);
  return straight(sum / 32.0);
}`,
    },
  ],
}

/** How strongly the lens bends at the largest amount. */
const bend = 0.3

/** A wide lens that swells the middle, or with a negative amount pinches it. The corners stay. */
export const lensDistortion: PostEffect = {
  kind: 'post',
  moves: true,
  id: 'lens-distortion',
  label: 'Lens distortion',
  params: [{ id: 'amount', label: 'Amount', type: 'number', default: 0.7, min: -0.6, max: 1, primary: true }],
  passes: [
    {
      // No pixel moves further than this share of the longest edge.
      reach: ({ amount }) => (0.28 * Math.abs(amount as number) * bend) / (1 + (amount as number) * bend),
      shader: `${linear}
uniform float u_amount;
vec4 effect(vec2 position) {
  if (u_amount == 0.0) return pixel(position);
  float k = u_amount * ${bend};
  vec2 away = position - u_size * 0.5;
  float square = dot(away, away) / dot(u_size * 0.5, u_size * 0.5);
  return straight(between(u_size * 0.5 + away * (1.0 + k * square) / (1.0 + k)));
}`,
    },
  ],
}

/** The image's longest edge up to which the mirrored picture is as sharp as the one it mirrors. */
const sharp = 2048

/**
 * A slice of the picture, mirrored, repeated around its middle once for each segment. A slice can
 * lie anywhere, so it is read from a copy of the whole image, not from the tile.
 */
export const kaleidoscope: PostEffect = {
  kind: 'post',
  id: 'kaleidoscope',
  label: 'Kaleidoscope',
  spills: ({ amount }) => (amount as number) > 0,
  params: [
    { id: 'amount', label: 'Amount', type: 'number', default: 1, min: 0, max: 1, primary: true },
    { id: 'segments', label: 'Segments', type: 'number', default: 3, min: 3, max: 12, step: 1, integer: true, primary: true },
    { id: 'angle', label: 'Turn', type: 'number', default: 0, min: 0, max: 360, primary: true },
    { id: 'zoom', label: 'Zoom', type: 'number', default: 1.2, min: 0.6, max: 2.5, primary: true },
  ],
  passes: [
    {
      reduced: sharp,
      shader: `
uniform float u_amount;
uniform float u_segments;
uniform float u_angle;
uniform float u_zoom;
vec4 effect(vec2 position) {
  vec4 color = pixel(position);
  if (u_amount == 0.0) return color;
  vec2 away = position - u_size * 0.5;
  float segment = 6.2831853 / u_segments;
  // Folded within each segment, so that it closes on itself for any number of them.
  float folded = abs(mod(atan(away.y, away.x) - radians(u_angle), segment) - segment * 0.5);
  // The slice that is shown looks up from the middle, where a portrait has its face.
  float angle = folded - segment * 0.25 - 1.5707963;
  vec2 from = u_size * 0.5 + vec2(cos(angle), sin(angle)) * length(away) / u_zoom;
  // Past an edge the picture is mirrored.
  from = u_size - abs(u_size - mod(from, 2.0 * u_size));
  vec4 there = reducedPixel(from);
  vec4 mixed = mix(vec4(color.rgb * color.a, color.a), vec4(there.rgb * there.a, there.a), u_amount);
  return mixed.a > 0.0 ? vec4(mixed.rgb / mixed.a, mixed.a) : vec4(0.0);
}`,
    },
  ],
}

/** Stray light on the film, coming in from two sides. The seed places it. */
export const lightLeak: PostEffect = {
  kind: 'post',
  id: 'light-leak',
  label: 'Light leak',
  params: [
    { id: 'amount', label: 'Amount', type: 'number', default: 0.7, min: 0, max: 1, primary: true },
    { id: 'color', label: 'Color', type: 'color', default: '#FF7A2F', primary: true },
    { id: 'rate', label: 'Swells a second', type: 'number', default: 0, min: 0, max: 1, motion: true },
  ],
  passes: [
    {
      shader: `${noise}
uniform float u_amount;
uniform vec3 u_color;
float leak(vec2 position, int which) {
  float side = hash(ivec2(which, 40)) < 0.5 ? 0.0 : 1.0;
  if (which == 1) side = hash(ivec2(0, 40)) < 0.5 ? 1.0 : 0.0;
  vec2 middle = vec2(side, 0.15 + 0.7 * hash(ivec2(which, 41))) * u_size;
  // Moving, each leak drifts up and down and back, the two against one another.
  middle.y += 0.12 * u_size.y * sin(6.2831853 * u_cycle) * (which == 0 ? 1.0 : -1.0);
  vec2 away = (position - middle) / (u_unit * vec2(0.34, 0.55) * (which == 0 ? 1.0 : 0.65));
  float uneven = noise(position / (u_unit * 0.13) + float(which) * 30.0);
  return exp(-dot(away, away) * (1.4 + 1.6 * uneven));
}
vec4 effect(vec2 position) {
  vec4 color = pixel(position);
  if (u_amount == 0.0) return color;
  vec3 first = u_color * leak(position, 0) * 1.25;
  vec3 second = mix(u_color, vec3(1.0, 0.2, 0.55), 0.7) * leak(position, 1);
  vec3 light = clamp(first + second, 0.0, 1.0) * u_amount * (1.0 + 0.3 * sin(6.2831853 * u_cycle));
  // Screened on, as light adds to what the film already has.
  return vec4(1.0 - (1.0 - color.rgb) * (1.0 - light), color.a);
}`,
    },
  ],
}

export const before = [bloom, vignette, zoomBlur, lensDistortion, kaleidoscope, lightLeak]
