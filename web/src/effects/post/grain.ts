import type { PostEffect } from '../../engine'

/** Film grain, strongest in the middle tones. Placed by the seed. */
export const grain: PostEffect = {
  kind: 'post',
  id: 'grain',
  label: 'Grain',
  params: [
    { id: 'amount', label: 'Amount', type: 'number', default: 0.3, min: 0, max: 1, primary: true },
    { id: 'coarseness', label: 'Coarseness', type: 'number', default: 1.4, min: 0.5, max: 4, primary: true },
    { id: 'rate', label: 'Changes a second', type: 'number', default: 0, min: 0, max: 24, motion: true },
  ],
  passes: [
    {
      shader: `
uniform float u_amount;
uniform float u_coarseness;

float speck(vec2 at) {
  ivec2 whole = ivec2(floor(at)) + ivec2(0, int(u_step) * 8191);
  vec2 part = fract(at);
  float top = mix(hash(whole), hash(whole + ivec2(1, 0)), part.x);
  float bottom = mix(hash(whole + ivec2(0, 1)), hash(whole + ivec2(1, 1)), part.x);
  return mix(top, bottom, part.y);
}
vec4 effect(vec2 position) {
  vec4 color = pixel(position);
  float noise = speck(position / max(1.0, u_unit * 0.001 * u_coarseness)) - 0.5;
  float light = dot(color.rgb, vec3(0.2126, 0.7152, 0.0722));
  float strength = u_amount * (0.65 - 0.5 * abs(light - 0.5));
  return vec4(clamp(color.rgb + noise * strength, 0.0, 1.0), color.a);
}`,
    },
  ],
}
