import { curveFunction, type Curve, type Params, type PostEffect } from '../../engine'

const straight: Curve = [
  [0, 0],
  [255, 255],
]
const channels = ['red', 'green', 'blue'] as const

/**
 * The output of every input of the three channels: the channel's own curve, then the curve of
 * all channels. Four entries to a vector, each entry the three bytes of one input.
 */
function table(params: Params): number[] {
  const all = curveFunction(params.rgb as Curve)
  const own = channels.map((channel) => curveFunction(params[channel] as Curve))
  return Array.from({ length: 256 }, (_, x) =>
    own.reduce((packed, curve, i) => packed + Math.round(all(curve(x))) * 256 ** i, 0),
  )
}

/** Remaps the tones of the picture along curves, one for all channels and one for each. */
export const curves: PostEffect = {
  kind: 'post',
  id: 'curves',
  label: 'Curves',
  params: [
    { id: 'rgb', label: 'All channels', type: 'curve', default: straight, primary: true },
    { id: 'red', label: 'Red', type: 'curve', default: straight, primary: true },
    { id: 'green', label: 'Green', type: 'curve', default: straight, primary: true },
    { id: 'blue', label: 'Blue', type: 'curve', default: straight, primary: true },
  ],
  passes: [
    {
      uniforms: ({ params }) => ({ u_table: table(params) }),
      shader: `
uniform vec4 u_table[64];
int entry(float value) {
  int x = int(value * 255.0 + 0.5);
  return int(u_table[x / 4][x % 4]);
}
vec4 effect(vec2 position) {
  vec4 color = pixel(position);
  ivec3 mapped = ivec3(entry(color.r) & 255, (entry(color.g) >> 8) & 255, (entry(color.b) >> 16) & 255);
  return vec4(vec3(mapped) / 255.0, color.a);
}`,
    },
  ],
}

const preset = (id: string, label: string, rgb: Curve) => ({
  id,
  label,
  params: { rgb, red: straight, green: straight, blue: straight } as Params,
})

/** Named curves. Each one sets every param. */
export const curvesPresets: readonly { id: string; label: string; params: Params }[] = [
  preset('linear', 'Linear', straight),
  preset('soft-contrast', 'Soft contrast', [
    [0, 0],
    [64, 52],
    [192, 204],
    [255, 255],
  ]),
  preset('strong-contrast', 'Strong contrast', [
    [0, 0],
    [64, 34],
    [192, 222],
    [255, 255],
  ]),
  preset('faded', 'Faded', [
    [0, 36],
    [64, 74],
    [192, 192],
    [255, 228],
  ]),
  preset('negative', 'Negative', [
    [0, 255],
    [255, 0],
  ]),
]
