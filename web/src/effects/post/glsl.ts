/** Declarations post passes share. */

/** Reading between pixels, for passes that move them by parts of one. */
export const linear = `
vec4 weighted(vec2 position) {
  vec4 color = pixel(position);
  return vec4(color.rgb * color.a, color.a);
}
/** The previous result at any position, with colors already multiplied by alpha. */
vec4 between(vec2 position) {
  vec2 low = floor(position - 0.5) + 0.5;
  vec2 part = position - low;
  return mix(
    mix(weighted(low), weighted(low + vec2(1.0, 0.0)), part.x),
    mix(weighted(low + vec2(0.0, 1.0)), weighted(low + vec2(1.0)), part.x),
    part.y
  );
}
/** Back to straight alpha. */
vec4 straight(vec4 color) { return color.a > 0.0 ? vec4(color.rgb / color.a, color.a) : vec4(0.0); }
`

/** Smooth random values from 0 to 1, a whole step apart. */
export const noise = `
float noise(vec2 at) {
  ivec2 whole = ivec2(floor(at));
  vec2 part = at - vec2(whole);
  part = part * part * (3.0 - 2.0 * part);
  float top = mix(hash(whole), hash(whole + ivec2(1, 0)), part.x);
  float bottom = mix(hash(whole + ivec2(0, 1)), hash(whole + ivec2(1, 1)), part.x);
  return mix(top, bottom, part.y);
}
`

export const luminance = `
float luminance(vec3 color) { return dot(color, vec3(0.2126, 0.7152, 0.0722)); }
`
