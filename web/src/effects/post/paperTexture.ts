import type { PostEffect } from '../../engine'
import { noise } from './glsl'

/** The image printed on rough, warm paper. */
export const paperTexture: PostEffect = {
  kind: 'post',
  id: 'paper-texture',
  label: 'Paper texture',
  params: [
    { id: 'amount', label: 'Amount', type: 'number', default: 0.6, min: 0, max: 1, primary: true },
    { id: 'coarseness', label: 'Coarseness', type: 'number', default: 1.2, min: 0.5, max: 3, primary: true },
  ],
  passes: [
    {
      shader: `${noise}
uniform float u_amount;
uniform float u_coarseness;
/** Height of the sheet: clumps of pulp with fibres across them. */
float pulp(vec2 at) {
  float height = 0.45 * noise(at / 9.0) + 0.3 * noise(at / 3.0 + 50.0) + 0.25 * noise(at + 90.0);
  vec2 slant = mat2(0.8, -0.6, 0.6, 0.8) * at;
  vec2 other = mat2(0.5, 0.866, -0.866, 0.5) * at;
  float fibres = max(noise(slant * vec2(0.08, 0.9)), noise(other * vec2(0.08, 0.9) + 30.0));
  return height + 0.45 * smoothstep(0.7, 0.95, fibres);
}
vec4 effect(vec2 position) {
  vec4 color = pixel(position);
  if (u_amount == 0.0) return color;
  vec2 at = position / (u_unit * 0.0022 * u_coarseness);
  float height = pulp(at);
  // Lit from the upper left, so that the sheet has a tooth.
  float relief = height - pulp(at + vec2(0.9));
  vec3 sheet = color.rgb * mix(vec3(1.0), vec3(1.0, 0.955, 0.86), u_amount);
  sheet = mix(sheet, vec3(0.93, 0.88, 0.76), 0.1 * u_amount);
  sheet *= 1.0 + u_amount * (relief * 0.34 + (height - 0.55) * 0.16);
  return vec4(clamp(sheet, 0.0, 1.0), color.a);
}`,
    },
  ],
}
