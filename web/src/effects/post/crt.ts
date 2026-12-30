import type { PostEffect } from '../../engine'

/** A picture tube: dark gaps between the scan lines and stripes of red, green and blue phosphor. */
export const crt: PostEffect = {
  kind: 'post',
  id: 'crt',
  label: 'CRT screen',
  params: [
    { id: 'lines', label: 'Scan lines', type: 'number', default: 220, min: 100, max: 420, step: 1, integer: true, primary: true },
    { id: 'intensity', label: 'Intensity', type: 'number', default: 0.55, min: 0, max: 1, primary: true },
    { id: 'rate', label: 'Rolls a second', type: 'number', default: 0, min: 0, max: 2, motion: true },
  ],
  passes: [
    {
      reach: ({ lines }) => 1 / ((lines as number) * 3),
      shader: `
uniform float u_lines;
uniform float u_intensity;
vec4 effect(vec2 position) {
  vec4 color = pixel(position);
  if (u_intensity == 0.0) return color;
  float period = u_unit / u_lines;
  // The beam smears a little along its line.
  vec4 left = pixel(position - vec2(period / 3.0, 0.0));
  vec4 right = pixel(position + vec2(period / 3.0, 0.0));
  vec3 soft = color.rgb * 0.5 + (left.rgb * left.a + right.rgb * right.a) * 0.25 + color.rgb * (2.0 - left.a - right.a) * 0.25;
  vec3 beam = mix(color.rgb, soft, u_intensity);
  // Below three pixels a period the pattern would only make moiré.
  float fine = smoothstep(2.0, 3.5, period);
  float line = 0.5 + 0.5 * cos(6.2831853 * position.y / period);
  beam *= mix(1.0, line, u_intensity * 0.55 * fine);
  vec3 stripes = 0.5 + 0.5 * cos(6.2831853 * (position.x / period - vec3(0.0, 0.3333, 0.6667)));
  beam *= mix(vec3(1.0), 0.55 + 0.9 * stripes, u_intensity * 0.45 * fine);
  // Gives back the light the gaps take.
  beam *= 1.0 + 0.4 * u_intensity * fine;
  // A moving screen has a darker band rolling down it, as a camera sees one.
  float roll = pow(0.5 + 0.5 * cos(6.2831853 * (position.y / u_size.y - u_cycle)), 6.0);
  beam *= 1.0 - 0.45 * u_intensity * u_moving * roll;
  return vec4(min(beam, 1.0), color.a);
}`,
    },
  ],
}
