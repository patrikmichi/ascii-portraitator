import type { PostEffect } from '../../engine'
import { noise } from './glsl'

/** Specks, hairs and scratches of an old print. The seed places them. */
export const dustScratches: PostEffect = {
  kind: 'post',
  id: 'dust-scratches',
  label: 'Dust and scratches',
  params: [{ id: 'amount', label: 'Amount', type: 'number', default: 0.6, min: 0, max: 1, primary: true }],
  passes: [
    {
      shader: `${noise}
uniform float u_amount;
vec4 effect(vec2 position) {
  vec4 color = pixel(position);
  if (u_amount == 0.0) return color;
  float light = 0.0;
  float dark = 0.0;
  float grid = u_unit * 0.045;
  ivec2 home = ivec2(floor(position / grid));
  for (int dy = -1; dy <= 1; dy++) {
    for (int dx = -1; dx <= 1; dx++) {
      ivec2 spot = home + ivec2(dx, dy);
      if (hash(spot) > u_amount * 0.5) continue;
      vec2 middle = (vec2(spot) + vec2(hash(spot + 100), hash(spot + 200))) * grid;
      float size = hash(spot + 300);
      vec2 away = position - middle;
      float wobble = (noise(position / (u_unit * 0.003)) - 0.5) * u_unit * 0.004;
      float speck = u_unit * (0.0006 + 0.0034 * size * size * size);
      float ink = clamp(speck - length(away) + wobble * size + 0.5, 0.0, 1.0);
      // A few are hairs: short curved lines.
      if (hash(spot + 400) < 0.14) {
        vec2 curl = away - vec2(hash(spot + 500) - 0.5, hash(spot + 600) - 0.5) * grid;
        float bend = length(curl * vec2(1.0, 0.45 + 0.9 * size)) - grid * (0.2 + 0.4 * size) + wobble * 3.0;
        ink = clamp(u_unit * 0.0006 - abs(bend) + 0.5, 0.0, 1.0) * step(length(away), grid * 0.45);
      }
      if (hash(spot + 700) < 0.65) light = max(light, ink * 0.9);
      else dark = max(dark, ink * 0.8);
    }
  }
  int scratches = int(u_amount * 9.0 + 0.5);
  for (int i = 0; i < scratches; i++) {
    float at = hash(ivec2(i, 800)) * u_size.x + (noise(vec2(position.y / (u_unit * 0.2), float(i) * 9.0)) - 0.5) * u_unit * 0.02;
    float start = hash(ivec2(i, 801)) * u_size.y - u_unit * 0.2;
    float along = (position.y - start) / (u_unit * (0.15 + 0.7 * hash(ivec2(i, 802))));
    if (along < 0.0 || along > 1.0) continue;
    float width = max(0.7, u_unit * 0.0007);
    float ink = clamp(width - abs(position.x - at) + 0.5, 0.0, 1.0) * sin(along * 3.14159);
    light = max(light, ink * 0.75);
  }
  vec3 marked = mix(mix(color.rgb, vec3(0.95, 0.93, 0.88), light), vec3(0.08, 0.06, 0.05), dark);
  return vec4(marked, color.a);
}`,
    },
  ],
}
