import type { PostEffect } from '../../engine'
import { linear, luminance, noise } from './glsl'

/** How far color smears and lines slip, as shares of the longest edge. */
const smear = 0.016
const slip = 0.006

/** A worn video tape: smeared color, soft and unsteady lines and a band of bad tracking. */
export const vhs: PostEffect = {
  kind: 'post',
  moves: true,
  id: 'vhs',
  label: 'Video tape',
  params: [{ id: 'amount', label: 'Amount', type: 'number', default: 0.7, min: 0, max: 1, primary: true }],
  passes: [
    {
      reach: ({ amount }) => (amount as number) * (smear + slip * 5),
      shader: `${linear}${luminance}${noise}
uniform float u_amount;
vec4 effect(vec2 position) {
  vec4 color = pixel(position);
  if (u_amount == 0.0) return color;
  float line = floor(position.y / max(1.0, u_unit / 260.0));
  float shake = noise(vec2(line * 0.11, 7.0)) - 0.5 + (hash(ivec2(int(line), 11)) - 0.5) * 0.35;
  // The head loses the tape in one band.
  float band = 1.0 - smoothstep(0.0, 0.035, abs(position.y / u_size.y - 0.72 - 0.22 * hash(ivec2(5, 5))));
  shake = shake + band * (noise(vec2(line * 0.6, 3.0)) - 0.3) * 8.0;
  float moved = clamp(shake * ${slip}, -5.0 * ${slip}, 5.0 * ${slip}) * u_amount * u_unit;
  vec2 at = position + vec2(moved, 0.0);
  float wide = ${smear} * u_amount * u_unit;
  vec4 sharp = (between(at) * 2.0 + between(at - vec2(wide * 0.1, 0.0)) + between(at + vec2(wide * 0.1, 0.0))) * 0.25;
  vec4 spread = vec4(0.0);
  for (int i = 0; i < 8; i++) spread += between(at - vec2(wide * float(i) / 7.0, 0.0)) / 8.0;
  vec3 soft = straight(sharp).rgb;
  vec3 hue = straight(spread).rgb;
  // Lightness stays where it is, while color trails to the right and fades.
  vec3 tape = luminance(soft) + (hue - luminance(hue)) * (1.0 + 0.25 * u_amount);
  tape = mix(tape, tape * 0.9 + 0.07, u_amount);
  float snow = hash(ivec2(floor(position / max(1.0, u_unit * 0.0016)))) - 0.5;
  float streak = step(0.985 - band * 0.2, noise(vec2(position.x / (u_unit * 0.02), line * 3.7))) * (0.15 + 0.5 * band);
  tape += u_amount * (snow * 0.13 + streak);
  tape *= 1.0 - 0.08 * u_amount * step(0.5, fract(line * 0.5));
  return vec4(clamp(tape, 0.0, 1.0), straight(sharp).a);
}`,
    },
  ],
}
