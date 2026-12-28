import type { PostEffect } from '../../engine'

/** The image's longest edge up to which the mirrored picture is as sharp as the one it mirrors. */
const sharp = 2048

/**
 * One wedge of the picture mirrored around its middle. A wedge can lie anywhere, so it is read
 * from a copy of the whole image, not from the tile.
 */
export const kaleidoscope: PostEffect = {
  kind: 'post',
  id: 'kaleidoscope',
  label: 'Kaleidoscope',
  spills: ({ amount }) => (amount as number) > 0,
  params: [
    { id: 'amount', label: 'Amount', type: 'number', default: 1, min: 0, max: 1, primary: true },
    { id: 'segments', label: 'Segments', type: 'number', default: 6, min: 3, max: 16, step: 1, integer: true, primary: true },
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
  float wedge = 6.2831853 / u_segments;
  float turn = radians(u_angle);
  float folded = abs(mod(atan(away.y, away.x) - turn, 2.0 * wedge) - wedge);
  // The wedge that is shown looks up from the middle, where a portrait has its face.
  float angle = folded - wedge * 0.5 - 1.5707963;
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
