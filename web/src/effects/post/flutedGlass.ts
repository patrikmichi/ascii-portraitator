import type { PostEffect } from '../../engine'
import { linear } from './glsl'

/** Upright ribs of glass in front of the picture, each bending what is behind it. */
export const flutedGlass: PostEffect = {
  kind: 'post',
  moves: true,
  id: 'fluted-glass',
  label: 'Fluted glass',
  params: [
    { id: 'amount', label: 'Amount', type: 'number', default: 0.75, min: 0, max: 1, primary: true },
    { id: 'width', label: 'Rib width', type: 'number', default: 0.045, min: 0.012, max: 0.08, primary: true },
    { id: 'offset', label: 'Offset', type: 'number', default: 0, min: 0, max: 1, primary: true },
  ],
  passes: [
    {
      reach: ({ amount, width }) => (amount as number) * (width as number),
      shader: `${linear}
uniform float u_amount;
uniform float u_width;
uniform float u_offset;
vec4 effect(vec2 position) {
  if (u_amount == 0.0) return pixel(position);
  float rib = max(4.0, u_width * u_unit);
  // Across a rib, from -1 at its left edge to 1 at its right.
  float across = fract(position.x / rib + u_offset) * 2.0 - 1.0;
  float bend = across * across * across * 0.5 + across * 0.5;
  vec4 color = straight(between(position + vec2(bend * u_amount * u_width * u_unit, 0.0)));
  float edge = pow(abs(across), 6.0);
  float shine = exp(-40.0 * (across + 0.55) * (across + 0.55));
  color.rgb = color.rgb * (1.0 - 0.45 * u_amount * edge) + 0.12 * u_amount * shine;
  return color;
}`,
    },
  ],
}
