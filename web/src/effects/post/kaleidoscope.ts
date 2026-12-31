import type { PostEffect } from '../../engine'

/** The image's longest edge up to which the mirrored picture is as sharp as the one it mirrors. */
const sharp = 2048

/**
 * A slice of the picture, mirrored, repeated around a place once for each segment. A slice can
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
    { id: 'center', label: 'Position', type: 'point', default: [0.5, 0.5], primary: true, leftOut: true },
  ],
  passes: [
    {
      reduced: sharp,
      shader: `
uniform float u_amount;
uniform float u_segments;
uniform float u_angle;
uniform float u_zoom;
uniform vec2 u_center;
vec4 effect(vec2 position) {
  vec4 color = pixel(position);
  if (u_amount == 0.0) return color;
  vec2 away = position - u_size * u_center;
  float segment = 6.2831853 / u_segments;
  // Folded within each segment, so that it closes on itself for any number of them.
  float folded = abs(mod(atan(away.y, away.x) - radians(u_angle), segment) - segment * 0.5);
  // The slice that is shown looks up from the middle, where a portrait has its face.
  float angle = folded - segment * 0.25 - 1.5707963;
  vec2 from = u_size * u_center + vec2(cos(angle), sin(angle)) * length(away) / u_zoom;
  // Past an edge the picture is mirrored.
  from = u_size - abs(u_size - mod(from, 2.0 * u_size));
  vec4 there = reducedPixel(from);
  vec4 mixed = mix(vec4(color.rgb * color.a, color.a), vec4(there.rgb * there.a, there.a), u_amount);
  return mixed.a > 0.0 ? vec4(mixed.rgb / mixed.a, mixed.a) : vec4(0.0);
}`,
    },
  ],
}
