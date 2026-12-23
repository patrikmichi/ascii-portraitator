import type { PostEffect } from '../../engine'

/** A soft shadow that the subject casts on what is behind it, drawn from the mask alone. */
export const dropShadow: PostEffect = {
  kind: 'post',
  id: 'drop-shadow',
  label: 'Drop shadow',
  scoped: false,
  spills: ({ opacity }) => (opacity as number) > 0,
  params: [
    { id: 'opacity', label: 'Opacity', type: 'number', default: 0.55, min: 0, max: 1, primary: true },
    { id: 'distance', label: 'Distance', type: 'number', default: 0.035, min: 0, max: 0.12, primary: true },
    { id: 'softness', label: 'Softness', type: 'number', default: 0.025, min: 0, max: 0.08, primary: true },
    { id: 'angle', label: 'Direction', type: 'number', default: 40, min: 0, max: 360, primary: true },
    { id: 'color', label: 'Color', type: 'color', default: '#000000', primary: true },
  ],
  passes: [
    {
      shader: `
uniform float u_opacity;
uniform float u_distance;
uniform float u_softness;
uniform float u_angle;
uniform vec3 u_color;
vec4 effect(vec2 position) {
  vec4 color = pixel(position);
  float inside = maskAt(position);
  if (inside >= 1.0 || u_opacity == 0.0) return color;
  float angle = radians(u_angle);
  vec2 from = position - vec2(cos(angle), sin(angle)) * u_distance * u_unit;
  float shade = 0.0;
  // A spiral covers the disc evenly.
  for (int i = 0; i < 64; i++) {
    float turn = float(i) * 2.399963;
    shade += maskAt(from + vec2(cos(turn), sin(turn)) * sqrt((float(i) + 0.5) / 64.0) * u_softness * u_unit);
  }
  vec4 shadow = vec4(u_color, shade / 64.0 * (1.0 - inside) * u_opacity);
  // On a transparent image there is no backdrop for the shadow to fall on: it goes underneath.
  vec4 top = u_backdrop == 1.0 ? color : shadow;
  vec4 under = u_backdrop == 1.0 ? shadow : color;
  float alpha = top.a + under.a * (1.0 - top.a);
  if (alpha <= 0.0) return vec4(0.0);
  return vec4((top.rgb * top.a + under.rgb * under.a * (1.0 - top.a)) / alpha, alpha);
}`,
    },
  ],
}
