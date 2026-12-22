import type { PostEffect } from '../../engine'

/** A line around the subject, drawn from the mask alone. */
export const outline: PostEffect = {
  kind: 'post',
  id: 'outline',
  label: 'Subject outline',
  scoped: false,
  spills: ({ opacity }) => (opacity as number) > 0,
  params: [
    { id: 'width', label: 'Width', type: 'number', default: 0.007, min: 0.001, max: 0.03, primary: true },
    { id: 'gap', label: 'Distance', type: 'number', default: 0.008, min: 0, max: 0.04, primary: true },
    { id: 'color', label: 'Color', type: 'color', default: '#FFFFFF', primary: true },
    { id: 'opacity', label: 'Opacity', type: 'number', default: 1, min: 0, max: 1, primary: true },
  ],
  passes: [
    {
      shader: `
uniform float u_width;
uniform float u_gap;
uniform vec3 u_color;
uniform float u_opacity;

/** How much subject there is within a distance, looking around in rings. */
float within(vec2 position, float radius) {
  float found = 0.0;
  for (int ring = 1; ring <= 3; ring++) {
    float at = radius * float(ring) / 3.0;
    for (int i = 0; i < 24; i++) {
      float angle = (float(i) + float(ring) / 3.0) * 0.2617994;
      found = max(found, maskAt(position + vec2(cos(angle), sin(angle)) * at));
    }
  }
  return found;
}
vec4 effect(vec2 position) {
  vec4 color = pixel(position);
  float inside = maskAt(position);
  if (inside >= 1.0 || u_opacity == 0.0) return color;
  float reached = within(position, (u_gap + u_width) * u_unit);
  if (reached == 0.0) return color;
  float kept = u_gap > 0.0 ? within(position, u_gap * u_unit) : 0.0;
  float ink = reached * (1.0 - max(kept, inside)) * u_opacity;
  float alpha = ink + color.a * (1.0 - ink);
  if (alpha <= 0.0) return vec4(0.0);
  return vec4((u_color * ink + color.rgb * color.a * (1.0 - ink)) / alpha, alpha);
}`,
    },
  ],
}
