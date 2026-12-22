import { toneStyle, type Effect, type Pass } from '../../src/engine'

/** Lets a test act in the middle of a rendering. */
export const hooks: { beforePost?: () => void } = {}

const radius = { id: 'radius', label: 'Radius', type: 'number', default: 0.02, min: 0, max: 0.05 } as const

/** Averages neighbors along one axis, as far as the radius. */
const spread = (axis: string): Pass => ({
  reach: (params) => params.radius as number,
  shader: `
uniform float u_radius;
vec4 effect(vec2 position) {
  vec4 sum = vec4(0.0);
  for (int i = -4; i <= 4; i++) sum += pixel(position + ${axis} * (float(i) / 4.0 * u_radius * u_unit));
  return sum / 9.0;
}`,
})

/** Effects that exercise what shipped effects may do: each kind of pass and input. */
export const testEffects: Effect[] = [
  {
    kind: 'adjust',
    id: 'lift',
    label: 'Lift',
    params: [{ id: 'lift', label: 'Lift', type: 'number', default: 0, min: -1, max: 1 }],
    passes: [
      {
        uniforms: ({ frame }) => ({ u_frameWidth: frame.width }),
        shader: `
uniform float u_lift;
uniform float u_frameWidth;
vec4 effect(vec2 position) {
  vec4 color = pixel(position);
  return vec4(color.rgb + (u_frameWidth == u_size.x ? u_lift : 0.0), 0.5);
}`,
      },
    ],
  },
  toneStyle,
  {
    kind: 'adjust',
    id: 'shade',
    label: 'Shade',
    params: [{ id: 'shade', label: 'Shade', type: 'number', default: 0, min: -1, max: 1 }],
    passes: [
      {
        shader: `
uniform float u_shade;
vec4 effect(vec2 position) {
  vec4 color = pixel(position);
  return vec4(color.rgb + u_shade * color.a, color.a);
}`,
      },
    ],
  },
  // A style whose later passes read what the earlier ones drew.
  {
    ...toneStyle,
    id: 'soft',
    label: 'Soft',
    params: [...toneStyle.params, radius],
    passes: [...toneStyle.passes, spread('vec2(1.0, 0.0)'), spread('vec2(0.0, 1.0)')],
  },
  {
    kind: 'post',
    id: 'clear',
    label: 'Clear',
    params: [],
    passes: [{ shader: `vec4 effect(vec2 position) { return vec4(0.0); }` }],
  },
  {
    kind: 'post',
    id: 'spread',
    label: 'Spread',
    params: [radius],
    passes: [spread('vec2(1.0, 0.0)'), spread('vec2(0.0, 1.0)')],
  },
  {
    kind: 'post',
    id: 'haze',
    label: 'Haze',
    params: [{ id: 'amount', label: 'Amount', type: 'number', default: 0.5, min: 0, max: 1 }],
    passes: [
      {
        reduced: true,
        uniforms: () => {
          hooks.beforePost?.()
          return {}
        },
        shader: `
uniform float u_amount;
vec4 effect(vec2 position) { return mix(pixel(position), reducedPixel(position), u_amount); }`,
      },
    ],
  },
  {
    kind: 'post',
    id: 'grain',
    label: 'Grain',
    params: [],
    passes: [
      {
        shader: `
vec4 effect(vec2 position) {
  vec4 color = pixel(position);
  return vec4(color.rgb + (hash(ivec2(position / (u_unit * 0.002))) - 0.5) * 0.3, color.a);
}`,
      },
    ],
  },
  {
    kind: 'post',
    id: 'noise',
    label: 'Noise',
    scoped: false,
    params: [],
    passes: [{ shader: `vec4 effect(vec2 position) { return vec4(vec3(hash(ivec2(position))), 1.0); }` }],
  },
]
