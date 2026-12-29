import type { Params, PostEffect } from '../../engine'
import { linear, luminance } from './glsl'

/** Points a run is read at. A run is a stretch of them that are all light enough. */
const samples = 32
/** Steps of brightness the points of a run are ordered by. */
const buckets = 32

/** How far from a point of a run its color is averaged, as a share of the image. */
const spread = 1 / 2800

const sorts = ({ amount, lines }: Params) => (amount as number) > 0 && (lines as number) > 0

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
  // Not `moves`: where it moves a pixel depends on the colors, and as it draws around the subject
  // nothing clips a text under it.
  spills: sorts,
  params: [
    { id: 'amount', label: 'Amount', type: 'number', default: 1, min: 0, max: 1, primary: true },
    { id: 'length', label: 'Longest run', type: 'number', default: 0.11, min: 0.02, max: 0.18, primary: true },
    { id: 'lines', label: 'Lines sorted', type: 'number', default: 0.3, min: 0, max: 1, primary: true },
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
      reach: (params) => (sorts(params) ? (params.length as number) + spread : 0),
      reduced: true,
      shader: `${linear}${luminance}
uniform float u_amount;
uniform float u_length;
uniform float u_threshold;
uniform float u_lines;
uniform float u_direction;
uniform float u_offset;
// Each point of the run's place from dark to light among the buckets, and how many are in each.
int bucket[${samples}];
int count[${buckets}];
/** The point of the run with a rank, the darkest first. Equal buckets keep the order they lie in. */
int ranked(int rank, int first, int last) {
  int of = 0;
  for (; of < ${buckets - 1} && rank >= count[of]; of++) rank -= count[of];
  for (int i = first; i <= last; i++) {
    if (bucket[i] == of && rank-- == 0) return i;
  }
  return last;
}
// The color of a point of a run, premultiplied: the average of a share of the image around it, so
// that a sharp export and a small preview read the same.
vec4 taken(vec2 at) {
  float apart = u_unit * ${spread};
  vec2 mirrored = vec2(apart, -apart);
  return (weighted(at - apart) + weighted(at + mirrored) + weighted(at - mirrored) + weighted(at + apart)) / 4.0;
}
vec4 effect(vec2 position) {
  vec4 color = pixel(position);
  if (u_amount == 0.0) return color;
  bool down = u_direction < 2.0;
  float along = down ? position.y : position.x;
  float across = down ? position.x : position.y;
  // A share of the image, so that the lines fall in the same places at every size.
  float thick = u_unit * 0.006;
  int line = int(floor(across / thick));
  // The lines left as they are keep the picture readable between the streaks.
  if (hash(ivec2(line, 13)) >= u_lines) return color;
  // All of a line's width is read along its middle, so that it moves as one streak.
  float middle = (float(line) + 0.5) * thick;
  float span = u_length * u_unit * (0.45 + 0.55 * hash(ivec2(line, 11)));
  float shift = (hash(ivec2(line, 7)) + u_offset) * span;
  float start = floor((along + shift) / span) * span - shift;
  float inside = clamp((along - start) / span, 0.0, 0.9999) * float(${samples});
  int mine = int(inside);
  float step = span / float(${samples});
  // The run is followed outward from here to the first dark sample on either side.
  int first = mine;
  int last = mine;
  for (int way = -1; way <= 1; way += 2) {
    for (int i = way < 0 ? mine : mine + 1; i >= 0 && i < ${samples}; i += way) {
      float at = start + (float(i) + 0.5) * step;
      vec4 around = reducedPixel(down ? vec2(middle, at) : vec2(at, middle));
      if (luminance(around.rgb) * around.a < u_threshold) {
        if (i == mine) return color;
        break;
      }
      first = min(first, i);
      last = max(last, i);
    }
  }
  if (last <= first) return color;
  for (int i = first; i <= last; i++) {
    float at = start + (float(i) + 0.5) * step;
    vec4 read = taken(down ? vec2(middle, at) : vec2(at, middle));
    // By the square root, so that dark colors are told apart as well as light ones.
    bucket[i] = min(int(sqrt(luminance(read.rgb)) * float(${buckets})), ${buckets - 1});
    count[bucket[i]]++;
  }
  // The run's colors from dark to light, or the other way for the opposite direction.
  float place = clamp(inside - 0.5, float(first), float(last));
  int low = int(floor(place));
  int high = min(low + 1, last);
  bool rising = u_direction == 0.0 || u_direction == 2.0;
  int darker = ranked(rising ? low - first : last - low, first, last);
  int lighter = ranked(rising ? high - first : last - high, first, last);
  float at = start + (float(darker) + 0.5) * step;
  vec4 from = taken(down ? vec2(middle, at) : vec2(at, middle));
  at = start + (float(lighter) + 0.5) * step;
  vec4 to = taken(down ? vec2(middle, at) : vec2(at, middle));
  return straight(mix(vec4(color.rgb * color.a, color.a), mix(from, to, place - float(low)), u_amount));
}`,
    },
  ],
}
