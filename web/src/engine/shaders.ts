export const vertexShader = `#version 300 es
void main() {
  gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4.0 - 1.0, 0.0, 1.0);
}`

/** Texture unit of every sampler below. Samplers of different types cannot share a unit. */
export const units = {
  u_input: 0,
  u_source: 1,
  u_reduced: 2,
  u_mask: 3,
  u_cells: 4,
  u_colors: 5,
  u_atlas: 6,
  u_photo: 7,
  u_blurred: 8,
  u_picture: 9,
  u_letters: 10,
} as const

// Positions are in pixels of the whole image, row 0 at the top, so a tile draws what the
// whole image would. Framebuffer row 0 is the image's top row, and readPixels needs no flip.
const header = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp usampler2D;
precision highp sampler2DArray;

uniform vec2 u_origin;
uniform vec2 u_size;
uniform float u_unit;
uniform uint u_seed;
uniform vec4 u_crop;
uniform vec2 u_photoSize;
uniform ivec2 u_grid;
/** The recipe's backdrop: 0 palette, 1 transparent, 2 original, 3 blurred. */
uniform float u_backdrop;
/** The recipe's intensity.coverage. */
uniform float u_coverage;
/** 1 where the finished layers are cut along the mask, so that none of them is cut before. */
uniform float u_open;
/** 1 where a transparent image is cut along the mask once the layers lie together. */
uniform float u_unmasked;
/** The time of a moving effect, as \`Time\` in motion.ts has it. All 0 when it is still. */
uniform float u_cycle;
uniform float u_step;
uniform float u_loop;
uniform float u_moving;

uniform sampler2D u_input;
uniform sampler2D u_source;
uniform sampler2D u_reduced;
uniform sampler2D u_mask;
/** Where the texts that are part of the photo are, over the whole picture. */
uniform sampler2D u_letters;
uniform usampler2D u_cells;
uniform usampler2D u_colors;
uniform sampler2DArray u_atlas;

out vec4 outColor;

// Nearest pixel of the tile's copy, clamped to the image and then to the tile.
vec4 tileTexel(sampler2D image, vec2 position) {
  vec2 inside = clamp(position, vec2(0.5), u_size - 0.5);
  // Whole numbers are subtracted as integers, so rounding cannot differ between tiles.
  return texelFetch(image, clamp(ivec2(floor(inside)) - ivec2(u_origin), ivec2(0), textureSize(image, 0) - 1), 0);
}
/** The previous pass's result. */
vec4 pixel(vec2 position) { return tileTexel(u_input, position); }
/** The image as it entered this effect. */
vec4 sourcePixel(vec2 position) { return tileTexel(u_source, position); }
/** A small copy of the whole image as it entered this effect. */
vec4 reducedPixel(vec2 position) {
  // The copy is premultiplied, so that filtering it does not mix in the color of clear pixels.
  vec4 color = textureLod(u_reduced, position / u_size, 0.0);
  return color.a > 0.0 ? vec4(color.rgb / color.a, color.a) : vec4(0.0);
}

vec2 photoCoordinate(vec2 position) {
  return (u_crop.xy + position / u_size * u_crop.zw) / u_photoSize;
}
float photoLevel(sampler2D image) {
  vec2 texels = u_crop.zw / u_size * vec2(textureSize(image, 0)) / u_photoSize;
  return max(0.0, log2(max(texels.x, texels.y)));
}
bool inPhoto(vec2 uv) { return all(greaterThanEqual(uv, vec2(0.0))) && all(lessThanEqual(uv, vec2(1.0))); }
/** How much of the subject is at a position, 0 to 1. */
float maskAt(vec2 position) {
  vec2 uv = photoCoordinate(position);
  float subject = inPhoto(uv) ? textureLod(u_mask, uv, photoLevel(u_mask)).r : 0.0;
  // Laid over the subject, as the letters are laid into the photo.
  return subject + textureLod(u_letters, position / u_size, 0.0).r * (1.0 - subject);
}
/** maskAt for the alpha of a style's layer. A transparent image applies the mask to the layer itself. */
float subjectAt(vec2 position) {
  if (u_open == 1.0) return 1.0;
  float subject = maskAt(position);
  return u_backdrop == 1.0 ? step(0.5 / 255.0, subject) : subject;
}

uint cellIndex(ivec2 cell) {
  uvec4 value = texelFetch(u_cells, cell, 0);
  return value.r + value.g * 256u;
}
// How much of a cell the subject covers, whether or not coverage keeps its mark.
float cellCoverage(ivec2 cell) { return float(texelFetch(u_cells, cell, 0).b) / 255.0; }
// 0 for a cell in no mark, 1 for one that coverage left out, 2 for one it kept.
uint cellKept(ivec2 cell) { return texelFetch(u_cells, cell, 0).a; }
// Whether a style that draws whole marks over cells should draw none here. With everything
// marked it also draws where no cell is in a mark, up to the edge of the subject.
bool leftOut(ivec2 cell) { return u_coverage < 1.0 && cellKept(cell) != 2u; }
// Whether to draw the mark of a cell. What shapes a mark reads cellCoverage, so that a mark
// beside one left out keeps its shape.
bool drawn(ivec2 cell) { return cellCoverage(cell) > 0.0 && !leftOut(cell); }
vec3 cellColor(ivec2 cell, int plane) {
  return vec3(texelFetch(u_colors, cell + ivec2(0, plane * u_grid.y), 0).rgb) / 255.0;
}
/** Coverage of a glyph at a point of its cell, both axes 0 to 1. */
float glyph(uint index, vec2 inCell) {
  float level = max(0.0, log2(float(textureSize(u_atlas, 0).x) * float(u_grid.x) / u_size.x));
  return textureLod(u_atlas, vec3(inCell, float(index)), level).r;
}

/** A seeded random number from 0 to below 1, the same for the same whole numbers. */
float hash(ivec2 at) {
  uvec3 v = uvec3(uvec2(at), u_seed) * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> 16u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return float(v.x >> 8u) / 16777216.0;
}
`

export function fragmentShader(body: string): string {
  return `${header}${body}
void main() { outColor = effect(u_origin + gl_FragCoord.xy); }`
}

/** One channel of the blend mode numbered `u_blend`, as the CSS compositing specification has it. */
const blendFunction = `
float blendChannel(float under, float over_) {
  if (u_blend == 1.0) return under * over_;
  if (u_blend == 2.0) return under + over_ - under * over_;
  if (u_blend == 3.0) return under <= 0.5 ? 2.0 * under * over_ : 1.0 - 2.0 * (1.0 - under) * (1.0 - over_);
  if (u_blend == 4.0) {
    if (over_ <= 0.5) return under - (1.0 - 2.0 * over_) * under * (1.0 - under);
    float lifted = under <= 0.25 ? ((16.0 * under - 12.0) * under + 4.0) * under : sqrt(under);
    return under + (2.0 * over_ - 1.0) * (lifted - under);
  }
  if (u_blend == 5.0) return under == 0.0 ? 0.0 : over_ >= 1.0 ? 1.0 : min(1.0, under / (1.0 - over_));
  return abs(under - over_);
}`

/** The compose pass, with what a mixed one adds: to each photo backdrop, and to the layer. */
const compose = (declarations: string, fade: string, mix: string) => `
uniform vec3 u_background;
uniform sampler2D u_photo;
uniform sampler2D u_blurred;
uniform vec3 u_from;
uniform vec3 u_to;
uniform vec4 u_line;
uniform float u_radial;
uniform sampler2D u_picture;
uniform vec2 u_drawn;${declarations}
vec4 effect(vec2 position) {
  vec4 layer = pixel(position);
  vec4 back = vec4(u_background, 1.0);
  if (u_backdrop == 1.0) {
    back = vec4(0.0);
    // Cells overlap the subject's edge; a transparent image ends at the mask.
    if (u_open != 1.0 && u_unmasked != 1.0) layer.a *= maskAt(position);
  } else if (u_backdrop == 2.0) {
    vec2 uv = photoCoordinate(position);
    if (inPhoto(uv)) {
      vec4 photo = textureLod(u_photo, uv, photoLevel(u_photo));${fade}
      back.rgb = back.rgb * (1.0 - photo.a) + photo.rgb;
    }
  } else if (u_backdrop == 3.0) {
    vec4 photo = textureLod(u_blurred, position / u_size, 0.0);${fade}
    back.rgb = back.rgb * (1.0 - photo.a) + photo.rgb;
  } else if (u_backdrop == 4.0 || u_backdrop == 5.0) {
    // A color is a gradient between two of the same.
    vec2 along = u_line.zw - u_line.xy;
    vec2 from = position - u_line.xy;
    float t = u_radial == 1.0 ? length(from) / length(along) : dot(from, along) / dot(along, along);
    vec4 photo = vec4(mix(u_from, u_to, clamp(t, 0.0, 1.0)), 1.0);${fade}
    back.rgb = back.rgb * (1.0 - photo.a) + photo.rgb;
  } else if (u_backdrop == 6.0) {
    vec2 uv = (position - u_size / 2.0) / u_drawn + 0.5;
    if (inPhoto(uv)) {
      float level = max(0.0, log2(float(textureSize(u_picture, 0).x) / u_drawn.x));
      vec4 photo = textureLod(u_picture, uv, level);${fade}
      back.rgb = back.rgb * (1.0 - photo.a) + photo.rgb;
    }
  }${mix}
  float alpha = layer.a + back.a * (1.0 - layer.a);
  // What rounds to clear has no color either, so that a later pass that empties it changes nothing.
  if (alpha < 0.5 / 255.0) return vec4(0.0);
  return vec4((layer.rgb * layer.a + back.rgb * back.a * (1.0 - layer.a)) / alpha, alpha);
}`

/** Lays the style's layer over the backdrop. Photos are premultiplied, output alpha is straight. */
export const composeShader = compose('', '', '')

/**
 * The same with opacities and a blend mode, numbered as in `blends`, with the formulas of the
 * CSS compositing specification. It is a program of its own, so that a recipe without any of
 * these is drawn exactly as before.
 */
export const mixShader = compose(
  `
uniform float u_backdropOpacity;
uniform float u_styleOpacity;
uniform float u_blend;
${blendFunction}`,
  `
      photo *= u_backdropOpacity;`,
  `
  layer.a *= u_styleOpacity;
  if (u_blend != 0.0 && back.a > 0.0) {
    layer.rgb = vec3(blendChannel(back.r, layer.r), blendChannel(back.g, layer.g), blendChannel(back.b, layer.b));
  }`,
)

/** `layer` over `under`, mixed as `u_blend` says as far as there is something to mix with. */
const laidOver = `
vec4 laidOver(vec4 layer, vec4 under) {
  if (u_blend != 0.0 && under.a > 0.0) {
    vec3 mixed = vec3(blendChannel(under.r, layer.r), blendChannel(under.g, layer.g), blendChannel(under.b, layer.b));
    layer.rgb = mix(layer.rgb, mixed, under.a);
  }
  float alpha = layer.a + under.a * (1.0 - layer.a);
  if (alpha < 0.5 / 255.0) return vec4(0.0);
  return vec4((layer.rgb * layer.a + under.rgb * under.a * (1.0 - layer.a)) / alpha, alpha);
}`

/**
 * Lays a layer's marks, the input, over the layers below, the source. The blend mode takes hold
 * only as far as there is something below to mix with.
 */
export const overShader = `
uniform float u_opacity;
uniform float u_blend;
${blendFunction}
${laidOver}
vec4 effect(vec2 position) {
  vec4 layer = pixel(position);
  vec4 under = sourcePixel(position);
  layer.a *= u_opacity;
  // A transparent image ends at the mask.
  if (u_backdrop == 1.0 && u_open != 1.0 && u_unmasked != 1.0) layer.a *= maskAt(position);
  return laidOver(layer, under);
}`

/** Lays a text, the input, whose corner is at `u_at` of the picture, over the source. */
export const textShader = `
uniform vec2 u_at;
uniform float u_opacity;
uniform float u_blend;
${blendFunction}
${laidOver}
vec4 effect(vec2 position) {
  vec4 under = sourcePixel(position);
  ivec2 at = ivec2(floor(position - u_at));
  if (any(lessThan(at, ivec2(0))) || any(greaterThanEqual(at, textureSize(u_input, 0)))) return under;
  vec4 layer = texelFetch(u_input, at, 0);
  layer.a *= u_opacity;
  return laidOver(layer, under);
}`

/** Keeps a post effect's result only inside its scope. */
export const scopeShader = `
uniform float u_scope;
vec4 effect(vec2 position) {
  float weight = maskAt(position);
  if (u_scope == 2.0) weight = 1.0 - weight;
  vec4 before = sourcePixel(position);
  if (weight <= 0.0) return before;
  vec4 after = pixel(position);
  float alpha = mix(before.a, after.a, weight);
  if (alpha <= 0.0) return vec4(0.0);
  return vec4(mix(before.rgb * before.a, after.rgb * after.a, weight) / alpha, alpha);
}`

/**
 * Ends a transparent image at the mask, whatever the effects drew outside it. Where the source
 * has the texts under the effects, the image reaches as far as they do.
 */
export const clipShader = `
vec4 effect(vec2 position) {
  vec4 color = pixel(position);
  // A limit, not a factor, so the mask's soft edge is not applied a second time.
  // Letters past the mask are laid over its edge, so the two cover more together than either.
  float mask = maskAt(position);
  color.a = min(color.a, mask + sourcePixel(position).a * (1.0 - mask));
  return color.a > 0.0 ? color : vec4(0.0);
}`

/** Gives an adjustment's result the alpha of the frame it started from. */
export const alphaShader = `
vec4 effect(vec2 position) {
  return vec4(pixel(position).rgb, sourcePixel(position).a);
}`

/**
 * Puts a tile of the finished image on the canvas, premultiplied as a canvas holds it. The
 * canvas has row 0 at the bottom, so the rows are read from `u_from.y` down.
 */
export const presentShader = `
uniform vec2 u_from;
vec4 effect(vec2 position) {
  vec4 color = texelFetch(u_input, ivec2(gl_FragCoord.x + u_from.x, u_from.y - gl_FragCoord.y), 0);
  return vec4(color.rgb * color.a, color.a);
}`

/**
 * Copies a tile of a finished image into a texture, premultiplied and rounded as `premultiply`
 * does it. `u_from` is what is added to a place in the texture to find it in the tile.
 */
export const premultiplyShader = `
uniform vec2 u_from;
vec4 effect(vec2 position) {
  vec4 color = texelFetch(u_input, ivec2(gl_FragCoord.xy + u_from), 0);
  return vec4(color.rgb * color.a, color.a);
}`

/** A part of a finished image as it is. `u_from` is what is added to a place to find it in the image. */
export const cropShader = `
uniform vec2 u_from;
vec4 effect(vec2 position) {
  return texelFetch(u_input, ivec2(gl_FragCoord.xy + u_from), 0);
}`

/**
 * Lays the second picture of a merge, the input, over the first, the source, through the merge's
 * mask where `u_masked` is 1. The mask is in `u_reduced` and covers the whole picture.
 */
export const mergeShader = `
uniform float u_opacity;
uniform float u_blend;
uniform float u_masked;
${blendFunction}
${laidOver}
vec4 effect(vec2 position) {
  vec4 under = sourcePixel(position);
  vec4 layer = pixel(position);
  layer.a *= u_opacity;
  if (u_masked == 1.0) layer.a *= texture(u_reduced, position / u_size).r;
  // Where nothing of the second shows, the first is left exactly as it was drawn.
  return layer.a <= 0.0 ? under : laidOver(layer, under);
}`

/**
 * A premultiplied picture drawn over the output, straight: its corner at `u_at` and `u_drawn`
 * pixels large. Outside it everything is transparent.
 */
export const placeShader = `
uniform sampler2D u_photo;
uniform vec2 u_at;
uniform vec2 u_drawn;
vec4 effect(vec2 position) {
  vec2 uv = (position - u_at) / u_drawn;
  if (!inPhoto(uv)) return vec4(0.0);
  float level = max(0.0, log2(float(textureSize(u_photo, 0).x) / u_drawn.x));
  vec4 color = textureLod(u_photo, uv, level);
  return color.a > 0.0 ? vec4(color.rgb / color.a, color.a) : vec4(0.0);
}`
