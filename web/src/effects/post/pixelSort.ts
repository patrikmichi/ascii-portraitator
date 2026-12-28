import type { PostEffect } from '../../engine'
import { linear, luminance } from './glsl'

/** Points a run is read at. A run is a stretch of them that are all light enough. */
const samples = 48

/**
 * Runs of light pixels ordered by brightness. Every line is cut into pieces of a length of its
 * own, set off by the seed, and each piece is read at the same points from all of its pixels, so
 * no run is longer than a piece and a tile needs no more than that around it. Where a run ends is
 * read from the small copy, so that the gaps between characters and lines do not cut it short.
 */
export const pixelSort: PostEffect = {
  kind: 'post',
  id: 'pixel-sort',
  label: 'Pixel sort',
  spills: ({ amount }) => (amount as number) > 0,
  params: [
    { id: 'amount', label: 'Amount', type: 'number', default: 1, min: 0, max: 1, primary: true },
    { id: 'length', label: 'Longest run', type: 'number', default: 0.11, min: 0.02, max: 0.18, primary: true },
    { id: 'threshold', label: 'Threshold', type: 'number', default: 0.02, min: 0, max: 0.9, primary: true },
    {
      id: 'direction',
      label: 'Direction',
      type: 'choice',
      default: 'down',
      options: [
        { value: 'down', label: 'Down' },
        { value: 'up', label: 'Up' },
        { value: 'right', label: 'Right' },
        { value: 'left', label: 'Left' },
      ],
      primary: true,
    },
    { id: 'offset', label: 'Offset', type: 'number', default: 0, min: 0, max: 1 },
  ],
  passes: [
    {
      reach: ({ amount, length }) => ((amount as number) > 0 ? (length as number) : 0),
      reduced: true,
      shader: `${linear}${luminance}
uniform float u_amount;
uniform float u_length;
uniform float u_threshold;
uniform float u_direction;
uniform float u_offset;
vec4 effect(vec2 position) {
  vec4 color = pixel(position);
  if (u_amount == 0.0) return color;
  bool down = u_direction < 2.0;
  float along = down ? position.y : position.x;
  float across = down ? position.x : position.y;
  float thick = max(1.0, floor(u_unit * 0.006));
  int line = int(floor(across / thick));
  // All of a line's width is read along its middle, so that it moves as one streak.
  float middle = (float(line) + 0.5) * thick;
  float span = u_length * u_unit * (0.45 + 0.55 * hash(ivec2(line, 11)));
  float shift = (hash(ivec2(line, 7)) + u_offset) * span;
  float start = floor((along + shift) / span) * span - shift;
  float inside = clamp((along - start) / span, 0.0, 0.9999) * float(${samples});
  int mine = int(inside);
  vec4 read[${samples}];
  float light[${samples}];
  int first = 0;
  int last = ${samples - 1};
  for (int i = 0; i < ${samples}; i++) {
    float at = floor(start + (float(i) + 0.5) / float(${samples}) * span) + 0.5;
    vec2 point = down ? vec2(middle, at) : vec2(at, middle);
    read[i] = weighted(point);
    light[i] = luminance(read[i].rgb);
    vec4 around = reducedPixel(point);
    if (luminance(around.rgb) * around.a < u_threshold) {
      if (i < mine) first = i + 1;
      else if (i > mine) last = min(last, i - 1);
      else return color;
    }
  }
  if (first > mine || last <= first) return color;
  // The run's colors from dark to light, or the other way for the opposite direction.
  float order = u_direction == 0.0 || u_direction == 2.0 ? 1.0 : -1.0;
  for (int i = first + 1; i <= last; i++) {
    vec4 moved = read[i];
    float key = light[i];
    int to = i;
    for (; to > first && (light[to - 1] - key) * order > 0.0; to--) {
      read[to] = read[to - 1];
      light[to] = light[to - 1];
    }
    read[to] = moved;
    light[to] = key;
  }
  float place = clamp(inside - 0.5, float(first), float(last));
  int low = int(floor(place));
  vec4 sorted = mix(read[low], read[min(low + 1, last)], place - float(low));
  return straight(mix(vec4(color.rgb * color.a, color.a), sorted, u_amount));
}`,
    },
  ],
}
