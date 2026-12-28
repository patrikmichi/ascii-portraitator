import type { PostEffect } from '../../engine'

/** The image's longest edge up to which a copy is as sharp as what it copies. */
const sharp = 2048

/** Copies of the subject trailing behind it, each fainter than the one before. */
export const echo: PostEffect = {
  kind: 'post',
  id: 'echo',
  label: 'Echo',
  scoped: false,
  spills: ({ amount }) => (amount as number) > 0,
  params: [
    { id: 'amount', label: 'Opacity', type: 'number', default: 0.7, min: 0, max: 1, primary: true },
    { id: 'distance', label: 'Distance', type: 'number', default: 0.16, min: 0.02, max: 0.2, primary: true },
    { id: 'copies', label: 'Copies', type: 'number', default: 3, min: 1, max: 8, step: 1, integer: true, primary: true },
    { id: 'angle', label: 'Direction', type: 'number', default: 0, min: 0, max: 360, primary: true },
  ],
  passes: [
    {
      // The copies lie far from where they come from, so they are read from a copy of the image.
      reduced: sharp,
      shader: `
uniform float u_amount;
uniform float u_distance;
uniform float u_copies;
uniform float u_angle;
vec4 effect(vec2 position) {
  vec4 color = pixel(position);
  float inside = maskAt(position);
  if (inside >= 1.0 || u_amount == 0.0) return color;
  float angle = radians(u_angle);
  vec2 apart = vec2(cos(angle), sin(angle)) * u_distance * u_unit / u_copies;
  vec4 echoes = vec4(0.0);
  // The nearest copy lies on top.
  for (float i = 1.0; i <= u_copies; i++) {
    vec2 from = position - apart * i;
    // What the crop cuts away has no copy: a read past the frame would repeat its edge.
    if (any(lessThan(from, vec2(0.0))) || any(greaterThan(from, u_size))) continue;
    float there = maskAt(from);
    if (there <= 0.0) continue;
    vec4 copy = reducedPixel(from);
    float share = there * u_amount * (1.0 - (i - 1.0) / u_copies);
    echoes += vec4(copy.rgb * copy.a, copy.a) * share * (1.0 - echoes.a);
  }
  echoes *= 1.0 - inside;
  vec4 under = vec4(color.rgb * color.a, color.a);
  vec4 both = echoes + under * (1.0 - echoes.a);
  return both.a > 0.0 ? vec4(both.rgb / both.a, both.a) : vec4(0.0);
}`,
    },
  ],
}
