import type { Mask } from '../masking/types'
import { leaveOut } from './coverage'
import { enhanceFaces } from '../portrait/detail'
import type { Face } from '../portrait/types'
import type { Bitmap, Rect } from './bitmap'
import { createCellCache } from './cellCache'
import { createPainter, detectSwatches, rgb, type Rgb } from './color'
import { loopSeconds, timeOf } from './motion'
import type { AdjustEffect, CellContext, Param, Params, Pass, Registry, StyleEffect } from './effect'
import { drawAtlas, fontById, loadFont, type Font, type LoadedFont } from './font'
import { checkCrop, fitSize, maxSize , type Turn } from './geometry'
import { turnedPhoto } from './turn'
import { gradientLine, pictureSize, softened } from './backdrop'
import { createGpu, type Gpu, type Target, type Textures, type Uniforms } from './gpu'
import { laidLast, leavesMark, letterInto, loadLettering, overlap, paintText, setText, touches, type Lettered, type Lettering, type SetText } from './textPaint'
import { createCellGrid, filled, type CellGrid } from './grid'
import { matteOf, type Matte } from './matte'
import { isGraph, parseGraph, type Graph } from './graph'
import { isMerged, secondsIn, type AnyRecipe, type MergedRecipe, type MergeMask } from './merge'
import { compile, planOfMerged, readSize, recipeOfPlan, type Plan } from './plan'
import { createMerger, onCard, type Drawn as Stage, type Placed, type Sides, type SideOptions } from './merged'
import { backdrops, blends, groundOf, layersOf, parseRecipe, RecipeError, scopes, shows, type LayerStatus, type Recipe } from './recipe'
import { averaged, blur, enlarged, premultiply, resample, spread } from './sample'
import { zoneCoverage } from './shapeMatch'
import { alphaShader, clipShader, composeShader, mixShader, overShader, placeShader, textShader, premultiplyShader, cropShader, presentShader, scopeShader } from './shaders'
import { createStore, type Store } from './store'
import { cuts, margin, planTiles, type Tile } from './tiles'

/**
 * The renderer keeps work on these objects between calls: pass new ones for changed pixels, and a
 * new list for changed faces.
 */
export interface Photo {
  image: Bitmap
  /** Aligned with the image. Without one, the image's own alpha marks the subject. */
  mask?: Mask
  /** The part of the photo to draw, the whole photo by default. */
  crop?: Rect
  /**
   * Sets the photo upright before anything else. The mask and faces stay in the image's pixels
   * and are turned with it; the crop is in the turned picture.
   */
  turn?: Turn
  /**
   * Set by `turnedPhoto` where it straightens a masked photo: the cutout itself, its colors
   * blended from the subject's pixels alone and its alpha what the photo and mask cover together.
   * `image` keeps the whole picture for the photo backdrops.
   */
  foreground?: Bitmap
  /** The user's own picture for the `picture` backdrop. A recipe only says that one is used. */
  picture?: Bitmap
  /** Pictures that the image nodes of a graph name. */
  pictures?: Readonly<Record<string, Bitmap>>
  /** Faces in the image's pixels, whose features `faceDetail` brings out. */
  faces?: readonly Face[]
}

export interface RenderOptions {
  /** Longest edge of the image, at most 8192. */
  size: number
  /**
   * The image is for the screen: a straightened photo may be turned from a copy of about the
   * size drawn, which is much quicker. Without it, as for an export, the whole photo is turned.
   */
  preview?: boolean
  /** Longest edge of the pieces the image is drawn in, a positive whole number. */
  tileSize?: number
  /**
   * Draws this part of the image alone, in its pixels. The image of `size` may then be larger
   * than can be drawn whole.
   */
  region?: Rect
  /**
   * Names whose picture this is, where one renderer draws several of one photo in turn: each then
   * keeps its own work beside the others', until `forget` lets go of it.
   */
  owner?: string
  /**
   * Draws the frame at this point of the recipe's loop, from 0 to below 1; 1 is 0 again. A frame
   * depends on the photo, recipe, size and phase alone. Without it the picture is still.
   */
  phase?: number
  /**
   * Keeps what a merged picture's nodes drew for the next rendering. With `self`, a recipe without
   * a merge is that node of one, drawn and kept as such.
   */
  sides?: Sides & { self?: string }
}

/** What a renderer draws: a recipe of version 1 or 2, or a graph. */
export type Picturable = AnyRecipe | Graph

export interface Rendering {
  /** Straight alpha. A canvas premultiplies it, so transparent output is encoded from this. */
  image: ImageData
  cells: CellGrid
}

/** Cells and adjustments work on a copy of the crop this large at most, whatever the output size. */
const frameSize = 2048
/** Longest edge of the copy that `reducedPixel` reads. */
const reducedSize = 512
/** Longest edge of the copy behind a blurred backdrop, at the usual softness. */
const blurredSize = 96
/** Averaged samples and cell grids kept for the next rendering, in bytes. */
const keptBytes = 64 * 1024 * 1024

interface Prepared {
  photo: Photo
  crop: Rect
  /** The crop of the photo with the mask applied to its alpha. */
  frame: Bitmap
}

/** A layer as it is made for a photo: the style's cells and what its passes are given. */
interface Sheet extends LayerStatus {
  style: StyleEffect
  cells: CellGrid
  frame: Bitmap
  /** Where the texts in the photo are, over the frame. */
  coverage?: Uint8Array | undefined
}

/** A sheet on the graphics processor. */
interface Drawable extends Sheet {
  textures: Textures
}

/** Everything about one rendering that does not depend on the output size. */
interface Scene {
  /** Set to draw, in place of the picture, how much of it the texts under the effects cover. */
  covering?: boolean
  picture: Bitmap | undefined
  gpu: Gpu
  recipe: Recipe
  phase: number | undefined
  /** The layers that are drawn, from the bottom up. */
  layers: readonly Drawable[]
  /**
   * The picture is drawn once as it is outside the subject and once as inside, and the two meet
   * along the mask: with background and subject layers there is then no gap between them and no
   * doubled edge.
   */
  split: boolean
  /** The layers are stacked whole, on either side of the mask, which then mixes the two. */
  apart: boolean
  /** Without a cutout, the stacked layers then end where the photo's own alpha does, once. */
  faded: boolean
  /**
   * For a layer of the whole photo over a photo with a cutout and alpha of its own: the two apart,
   * so that the mask divides the layers and the photo's alpha then ends all of them.
   */
  ends?: { photo: WebGLTexture; mask: WebGLTexture }
  /** A layer takes the whole photo, so the mask is not where the picture ends. */
  uncut: boolean
  texts: readonly Lettering[]
  /** The cells and the developed frame of the recipe's own style. */
  cells: CellGrid
  frame: Bitmap
  crop: Rect
  photo: Bitmap
  textures: Textures
  /**
   * The picture that the post effects are drawn over, in place of layers: the whole of it at a
   * size, or as much of it as this rendering reads.
   */
  base?: ((width: number, height: number) => Drawn) | undefined
}

function paramUniforms(schema: readonly Param[], params: Params): Uniforms {
  const uniforms: Uniforms = {}
  for (const param of schema) {
    const value = params[param.id]!
    const name = `u_${param.id}`
    if (param.type === 'number' || param.type === 'boolean') uniforms[name] = Number(value)
    else if (param.type === 'choice') uniforms[name] = param.options.findIndex((option) => option.value === value)
    else if (param.type === 'color') uniforms[name] = rgb(value as string).map((channel) => channel / 255)
  }
  return uniforms
}

/** The photo with everything but its subject transparent. */
export function cutout({ image, mask, foreground }: Photo): Bitmap {
  if (!mask) return image
  if (mask.width !== image.width || mask.height !== image.height || mask.data.length !== image.width * image.height) {
    throw new Error('The mask does not have the size of the photo.')
  }
  if (foreground) return foreground
  const data = new Uint8ClampedArray(image.data)
  for (let i = 0; i < mask.data.length; i++) data[i * 4 + 3] = (data[i * 4 + 3]! * mask.data[i]!) / 255
  return { width: image.width, height: image.height, data }
}

function prepare(photo: Photo): Prepared {
  const { image } = photo
  const crop = photo.crop ?? { x: 0, y: 0, width: image.width, height: image.height }
  checkCrop(crop, image)
  const { width, height } = fitSize(crop, Math.min(frameSize, Math.round(Math.max(crop.width, crop.height))))
  return { photo, crop, frame: resample(cutout(photo), width, height, crop) }
}

const bytes = (data: Uint8ClampedArray) => new Uint8Array(data.buffer, data.byteOffset, data.byteLength)

/** Uniforms that place a tile, or the whole frame, in the image and on the photo. */
function placement(
  origin: readonly [number, number],
  width: number,
  height: number,
  crop: Rect,
  photo: Bitmap,
): Uniforms {
  return {
    u_origin: origin,
    u_size: [width, height],
    u_unit: Math.max(width, height),
    u_crop: [crop.x, crop.y, crop.width, crop.height],
    u_photoSize: [photo.width, photo.height],
  }
}

/** The adjustments as they are run, each run of tones as one with one pass. */
function joinTones(adjustments: readonly AdjustEffect[]): Pick<AdjustEffect, 'params' | 'passes'>[] {
  const runs: AdjustEffect[][] = []
  for (const effect of adjustments) {
    const last = runs.at(-1)
    if (effect.tone && last?.[0]!.tone) last.push(effect)
    else runs.push([effect])
  }
  return runs.map((run) => (run[0]!.tone ? toned(run) : run[0]!))
}

function toned(run: readonly AdjustEffect[]): Pick<AdjustEffect, 'params' | 'passes'> {
  const params = run.flatMap((effect) => effect.params)
  const shader = `
${params.map((param) => `uniform float u_${param.id};`).join('\n')}
vec4 effect(vec2 position) {
  vec4 color = pixel(position);
  ${run.map((effect) => effect.tone).join('\n  ')}
  return vec4(clamp(color.rgb, 0.0, 1.0), color.a);
}`
  return { params, passes: [{ shader }] }
}

/** Runs the adjustments over the frame. Each one gets and leaves the frame's alpha. */
function adjust(gpu: Gpu, registry: Registry, recipe: Recipe, { crop, frame, photo }: Prepared, mask: WebGLTexture): Bitmap {
  // An adjustment with every number at its default changes nothing, so its passes are not run.
  const active = joinTones(
    registry.adjustments.filter(
      ({ params, passes, tone }) =>
        (passes.length || tone) && params.some((param) => param.type !== 'number' || recipe.adjust[param.id] !== param.default),
    ),
  )
  if (!active.length) return frame
  const { gl } = gpu
  const { width, height } = frame
  const source = gpu.texture('RGBA8', width, height, bytes(frame.data))
  const targets = [gpu.target(width, height), gpu.target(width, height), gpu.target(width, height)]
  const place = placement([0, 0], width, height, crop, photo.image)
  let current: WebGLTexture = source
  for (const effect of active) {
    const entry = current
    for (const pass of effect.passes) {
      // The effect's input must survive all its passes.
      const into = targets.find((each) => each.texture !== current && each.texture !== entry)!
      gpu.draw(
        pass.shader,
        into,
        [width, height],
        { u_input: current, u_source: entry, u_mask: mask },
        {
          ...place,
          ...paramUniforms(effect.params, recipe.adjust),
          ...pass.uniforms?.({ params: recipe.adjust, frame }),
        },
        { seed: recipe.seed, grid: [1, 1] },
      )
      current = into.texture
    }
    const restored = targets.find((each) => each.texture !== current)!
    gpu.draw(alphaShader, restored, [width, height], { u_input: current, u_source: source }, place, {
      seed: recipe.seed,
      grid: [1, 1],
    })
    current = restored.texture
  }
  const data = new Uint8ClampedArray(frame.data.length)
  gl.bindFramebuffer(gl.FRAMEBUFFER, targets.find((each) => each.texture === current)!.framebuffer)
  gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, bytes(data))
  gpu.check('the adjustments')
  gpu.release(targets, [source])
  return { width, height, data }
}

const swatches = new WeakMap<Bitmap, Map<number, Rgb[]>>()

/** `detectSwatches`, remembered for as long as the bitmap lives. */
function swatchesOf(image: Bitmap, count: number): Rgb[] {
  let found = swatches.get(image)
  if (!found) swatches.set(image, (found = new Map()))
  let colors = found.get(count)
  if (!colors) found.set(count, (colors = detectSwatches(image, count)))
  return colors
}

/**
 * What is kept of one photo: its frames, those of the cut photo and those of the whole one, and
 * its textures. `shape` gives the proportions of a drawing where they are not the crop's.
 */
interface Source {
  cut: ReturnType<typeof createFrames>
  whole: ReturnType<typeof createFrames>
  uploaded?: Upload | undefined
  shape?: { width: number; height: number }
}

interface Kept {
  store: Store
  cellsOf: ReturnType<typeof createCellCache>
}

/** What the store calls the cells of an owner start with, which no other name does. */
const cellsNamed = (owner: string) => `cells ${JSON.stringify(owner)} `

function styleCells(
  style: StyleEffect,
  recipe: Recipe,
  crop: Rect,
  frame: Bitmap,
  /** The frame before face detail, which the detected colors are taken from. */
  colors: Bitmap,
  /** The frame the tones are stretched over the range of, when it is not this one. */
  tonesOf: Bitmap | undefined,
  font: LoadedFont,
  face: Font,
  limit: number,
  phase: number | undefined,
  { store, cellsOf }: Kept,
  layer: number,
  /** The layer is cut along the mask afterwards, so its marks reach past the subject's edge. */
  meets: boolean,
  owner: string | undefined,
): CellGrid {
  const { params } = recipe.style
  const characters = [...(style.characters?.(params) ?? '')]
  const missing = characters.find((character) => !font.has(character.codePointAt(0)!))
  if (missing !== undefined) {
    const field = layer ? `layers[${layer - 1}].style.params` : 'style.params'
    throw new RecipeError(field, `the font has no character ${JSON.stringify(missing)}`)
  }
  const { mode, count } = recipe.color
  const swatchCount = mode === 'photo-palette' ? count : mode === 'photo' ? style.swatches?.(params) : undefined
  const { columns, rows } = style.grid(params, crop.height / crop.width, limit)
  const detected = swatchCount === undefined ? [] : swatchesOf(colors, swatchCount)
  const { brightness, contrast, coverage } = recipe.intensity
  const made = (past: boolean) => {
    const context: CellContext = {
      params,
      columns,
      rows,
      seed: recipe.seed,
      cycle: timeOf(style.params, params, phase, recipe.motion?.seconds ?? loopSeconds.default).u_cycle,
      painter: createPainter(recipe.color, detected, recipe.intensity),
      // By the shape of the crop, so that the characters are the same at every size.
      shapes: () => zoneCoverage(drawAtlas(characters, (crop.height * columns) / (crop.width * rows), face)),
      sample: (sampleColumns, sampleRows, smooth) => {
        const { width, height, data } = averaged(store, frame, sampleColumns, sampleRows, smooth)
        const samples = { width, height, data: data.slice() }
        const tones = tonesOf && averaged(store, tonesOf, sampleColumns, sampleRows, smooth)
        if (!past) return tones ? { ...samples, tonesOf: tones } : samples
        // The tones stay stretched over the subject as it is.
        return { ...spread(samples, Math.ceil(width / columns)), tonesOf: tones ?? samples }
      },
    }
    const key = [face.id, recipe.color, brightness, contrast, detected]
    const slot = past ? `${layer} past` : `${layer}`
    return leaveOut(cellsOf(style, context, frame, key, owner === undefined ? slot : `${JSON.stringify(owner)} ${slot}`), coverage)
  }
  // Only the cells the style leaves empty are taken from past the edge: many styles lay their
  // marks one after another, which would otherwise move those of the subject too.
  return meets ? filled(made(false), made(true)) : made(false)
}

/** The grid as textures, with an atlas when the cells hold characters. */
function cellTextures(gpu: Gpu, cells: CellGrid, aspect: number, face: Font): Textures {
  const { columns, rows, planes } = cells
  const count = columns * rows
  const index = new Uint8Array(count * 4)
  for (let i = 0; i < count; i++) {
    index[i * 4] = cells.index[i]! & 255
    index[i * 4 + 1] = cells.index[i]! >> 8
    index[i * 4 + 2] = (cells.whole ?? cells.coverage)[i]!
    index[i * 4 + 3] = cells.kept?.[i] ?? 0
  }
  const colors = new Uint8Array(count * planes * 4)
  for (let i = 0; i < count * planes; i++) {
    colors[i * 4] = cells.colors[i * 3]!
    colors[i * 4 + 1] = cells.colors[i * 3 + 1]!
    colors[i * 4 + 2] = cells.colors[i * 3 + 2]!
  }
  const textures: Textures = {
    u_cells: gpu.texture('RGBA8UI', columns, rows, index),
    u_colors: gpu.texture('RGBA8UI', columns, rows * planes, colors),
  }
  if (cells.glyphs.length) {
    const atlas = drawAtlas(cells.glyphs, (aspect * columns) / rows, face)
    textures.u_atlas = gpu.texture('R8', atlas.width, atlas.height, atlas.data, {
      filter: gpu.gl.LINEAR,
      mipmaps: true,
      layers: cells.glyphs.length,
    })
  }
  return textures
}

/** The size at which the whole photo fits a texture, and the scaling of its pixels to it. */
function textureSize(gpu: Gpu, image: Bitmap) {
  const scale = Math.min(1, gpu.maxTexture / Math.max(image.width, image.height))
  const width = Math.max(1, Math.floor(image.width * scale))
  const height = Math.max(1, Math.floor(image.height * scale))
  const fit = (pixels: Bitmap) => (scale < 1 ? resample(pixels, width, height) : pixels)
  return { width, height, fit }
}

const seeThrough = new WeakMap<Bitmap, boolean>()

/** Whether a photo has alpha of its own, so that it is not opaque everywhere. */
export function hasAlpha(image: Bitmap): boolean {
  let found = seeThrough.get(image)
  if (found === undefined) {
    found = false
    for (let i = 3; i < image.data.length && !found; i += 4) found = image.data[i]! < 255
    seeThrough.set(image, found)
  }
  return found
}

/** The alpha of an image the size of the photo, as `maskAt` reads it. */
function alphaTexture(gpu: Gpu, image: Bitmap): WebGLTexture {
  const { width, height, fit } = textureSize(gpu, image)
  const alpha = fit(image).data
  const mask = new Uint8Array(width * height)
  for (let i = 0; i < mask.length; i++) mask[i] = alpha[i * 4 + 3]!
  return gpu.texture('R8', width, height, mask, { filter: gpu.gl.LINEAR, mipmaps: true })
}

/** The subject in the whole photo, for `maskAt`. */
const maskTexture = (gpu: Gpu, photo: Photo): WebGLTexture => alphaTexture(gpu, cutout(photo))

/** The mask of a photo as the alpha of an image, without the photo's own, which the cutout holds. */
export function maskAlpha({ image, mask }: Photo): Bitmap {
  const data = new Uint8ClampedArray(4 * mask!.data.length)
  for (let i = 0; i < mask!.data.length; i++) data[i * 4 + 3] = mask!.data[i]!
  return { width: image.width, height: image.height, data }
}

/** The whole photo, premultiplied, for the original backdrop. */
function photoTexture(gpu: Gpu, image: Bitmap): WebGLTexture {
  const { width, height, fit } = textureSize(gpu, image)
  const data = bytes(premultiply(fit(image)).data)
  return gpu.texture('RGBA8', width, height, data, { filter: gpu.gl.LINEAR, mipmaps: true })
}

/** What one context holds of a photo. */
interface Upload {
  gpu: Gpu
  photo: Photo
  mask: WebGLTexture
  /** Made when a backdrop first needs it: it is the largest of the textures. */
  original?: WebGLTexture
  ends?: Scene['ends']
}

/** What a stage drew of `area`: on the graphics processor where a texture holds it, else read back. */
type Drawn = Stage & { /** Whoever gave it releases it. */ lent?: boolean }

/** A rectangle with `by` pixels more on every side, within the image. */
function grown({ x, y, width, height }: Rect, by: number, imageWidth: number, imageHeight: number): Rect {
  const [left, top] = [Math.max(0, x - by), Math.max(0, y - by)]
  return {
    x: left,
    y: top,
    width: Math.min(imageWidth, x + width + by) - left,
    height: Math.min(imageHeight, y + height + by) - top,
  }
}

/** The uniforms of the backdrops of the recipe's own. */
function ownBackdrop(recipe: Recipe, picture: Bitmap | undefined, width: number, height: number): Uniforms {
  const fraction = (color: string) => rgb(color).map((channel) => channel / 255)
  if (recipe.backdrop === 'picture') {
    if (!picture) return {}
    const drawn = pictureSize(picture, recipe.backdropPicture.fit, width, height)
    return { u_drawn: [drawn.width, drawn.height] }
  }
  if (recipe.backdrop !== 'color' && recipe.backdrop !== 'gradient') return {}
  const flat = recipe.backdrop === 'color'
  const { from, to, shape } = recipe.backdropGradient
  return {
    u_from: fraction(flat ? recipe.backdropColor : from),
    u_to: fraction(flat ? recipe.backdropColor : to),
    u_line: gradientLine(recipe.backdropGradient, width, height),
    u_radial: Number(shape === 'radial'),
  }
}

/** Whether a background layer is drawn, which the subject's layers then meet along the mask. */
const splits = (layers: readonly LayerStatus[], { mask }: Photo) =>
  mask !== undefined && layers.some((each) => shows(each) && each.layer.area === 'background')

/** Takes a finished tile from the framebuffer it is in, `from` the pixel given to `to` its place in the output. */
type Take = (image: Target, tile: Rect, from: readonly [number, number], to: readonly [number, number]) => void

/** Reads the tiles back into pixels. */
function readInto(gpu: Gpu, out: ImageData): Take {
  const { gl } = gpu
  return (image, { width, height }, from, [x, y]) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, image.framebuffer)
    gl.pixelStorei(gl.PACK_ROW_LENGTH, out.width)
    gl.pixelStorei(gl.PACK_SKIP_PIXELS, x)
    gl.pixelStorei(gl.PACK_SKIP_ROWS, y)
    gl.readPixels(from[0], from[1], width, height, gl.RGBA, gl.UNSIGNED_BYTE, bytes(out.data))
    gl.pixelStorei(gl.PACK_ROW_LENGTH, 0)
    gl.pixelStorei(gl.PACK_SKIP_PIXELS, 0)
    gl.pixelStorei(gl.PACK_SKIP_ROWS, 0)
  }
}

/** Draws the tiles to the context's canvas, of the output's size, which leaves the pixels on the GPU. */
function showOn(gpu: Gpu, output: { width: number; height: number }, seed: number): Take {
  const { gl } = gpu
  const { width, height } = output
  gl.canvas.width = width
  gl.canvas.height = height
  if (gl.drawingBufferWidth !== width || gl.drawingBufferHeight !== height) {
    throw new Error(`A canvas of ${width}×${height}px cannot be drawn.`)
  }
  return (image, tile, from, [x, y]) => {
    gl.scissor(x, height - y - tile.height, tile.width, tile.height)
    gpu.draw(
      presentShader,
      undefined,
      [width, height],
      { u_input: image.texture },
      { u_from: [from[0] - x, height - y + from[1]] },
      { seed, grid: [1, 1] },
    )
  }
}

/**
 * Puts the tiles into a texture through `shader`, which leaves the pixels on the GPU: reading them
 * back would wait for everything drawn before.
 */
function copyInto(gpu: Gpu, shader: string, into: Target, width: number, height: number, seed: number): Take {
  return (image, tile, from, [x, y]) => {
    gpu.gl.scissor(x, y, tile.width, tile.height)
    gpu.draw(shader, into, [width, height], { u_input: image.texture }, { u_from: [from[0] - x, from[1] - y] }, { seed, grid: [1, 1] })
  }
}

let lettering: OffscreenCanvas | undefined

/** The texts as they lie in `area`, one over another. `faded` gives each the alpha its opacity leaves it. */
function textTexture(gpu: Gpu, texts: readonly SetText[], area: Tile, faded = false): WebGLTexture {
  lettering ??= new OffscreenCanvas(1, 1)
  lettering.width = area.width
  lettering.height = area.height
  const context = lettering.getContext('2d', { willReadFrequently: true })!
  for (const set of texts) {
    context.globalAlpha = faded ? set.text.opacity : 1
    paintText(context, set, area)
  }
  const { gl } = gpu
  const texture = gpu.texture('RGBA8', area.width, area.height, null)
  gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, lettering)
  return texture
}

const textUniforms = ({ text }: SetText, { x, y }: Tile): Uniforms => ({
  u_at: [x, y],
  u_opacity: text.opacity,
  u_blend: blends.indexOf(text.blend),
})

/** The finished picture below the texts that are laid last, kept while only those change. */
interface Below {
  gpu: Gpu
  key: string
  /** The parts of the photo it was drawn from. */
  parts: readonly unknown[]
  target: Target
  width: number
  height: number
}

/** Lays texts over a kept picture and puts the result on the canvas. */
function showOver({ gpu, target, width, height }: Below, texts: readonly Lettering[], seed: number): ImageBitmap {
  const whole = { x: 0, y: 0, width, height }
  const spare = [gpu.target(width, height), gpu.target(width, height)]
  let image = target
  texts.forEach((each) => {
    const set = setText(each, { width, height })
    if (!touches(set, whole)) return
    const part = overlap(set.bounds, whole)
    const letters = textTexture(gpu, [set], part)
    const into = spare[image === spare[0] ? 1 : 0]!
    const uniforms = { u_origin: [0, 0], u_size: [width, height], ...textUniforms(set, part) }
    gpu.draw(textShader, into, [width, height], { u_input: letters, u_source: image.texture }, uniforms, { seed, grid: [1, 1] })
    gpu.release([], [letters])
    image = into
  })
  showOn(gpu, whole, seed)(image, whole, [0, 0], [0, 0])
  const picture = (gpu.gl.canvas as OffscreenCanvas).transferToImageBitmap()
  gpu.release(spare, [])
  gpu.check(`a picture of ${width}×${height}px`)
  return picture
}

/** Draws the style, the backdrop and the first `postCount` post effects, tile by tile. */
function drawImage(
  registry: Registry,
  scene: Scene,
  width: number,
  height: number,
  postCount: number,
  tileSize: number,
  region: Rect,
  take: Take,
): void {
  const { gpu, recipe, layers, split, apart, crop, frame: developed, photo } = scene
  const { gl } = gpu
  const unit = Math.max(width, height)
  const effectOf = (id: string) => registry.post.find((each) => each.id === id)!
  // The coverage of the letters is drawn by the effects that move the picture, and by no other.
  const chain = scene.covering ? recipe.post.filter((step) => effectOf(step.id).moves) : recipe.post
  const posts = chain.slice(0, postCount).map((step) => ({ step, effect: effectOf(step.id) }))
  const seconds = recipe.motion?.seconds ?? loopSeconds.default
  const timed = (schema: readonly Param[], params: Params) => timeOf(schema, params, scene.phase, seconds)
  // Motion effects at rest have no passes to run.
  const moving = (recipe.motion?.effects ?? []).flatMap(({ id, params }) => {
    const effect = registry.motion.find((each) => each.id === id)!
    const time = timed(effect.params, params)
    return time.u_moving ? effect.passes.map((pass) => ({ pass, params, uniforms: { ...paramUniforms(effect.params, params), ...time } })) : []
  })

  // The copy is a rendering of its own, so it does not depend on the tiles.
  const reduced = posts.map(({ effect }, index) => {
    const sizes = effect.passes.flatMap(({ reduced }) => (reduced ? [reduced === true ? reducedSize : reduced] : []))
    if (!sizes.length) return undefined
    const longest = Math.min(Math.max(...sizes), unit, gpu.maxTexture)
    const small = fitSize({ width, height }, longest)
    const copy = gpu.target(small.width, small.height, gl.LINEAR)
    const whole = { x: 0, y: 0, ...small }
    const take = copyInto(gpu, premultiplyShader, copy, small.width, small.height, recipe.seed)
    drawImage(registry, scene, small.width, small.height, index, Math.min(tileSize, longest), whole, take)
    return copy
  })

  // Reaches add up along a chain: what a pass reads, the passes before it must have drawn. A step
  // is the styles or a post effect, in drawing order. Layers read nothing of one another, so the
  // styles reach as far as the one among them that reaches farthest.
  const reachesOf = (passes: readonly Pass[], params: Params) => passes.map((pass) => pass.reach?.(params) ?? 0)
  const styled = layers.map(({ style, layer }) =>
    reachesOf(style.passes, layer.style.params).concat(moving.map(({ pass, params }) => pass.reach?.(params) ?? 0)),
  )
  const farthest = styled.reduce<number[]>((most, each) => (margin(each, unit) > margin(most, unit) ? each : most), [])
  const steps = [scene.covering ? [] : farthest].concat(posts.map(({ step, effect }) => reachesOf(effect.passes, step.params)))

  const set = scene.texts.map((each) => setText(each, { width, height }))
  const under = set.filter(({ text }) => text.effects && !text.into)
  const over = set.filter(({ text }) => laidLast(text))

  /** Draws the steps from `from` up to `to` over what the steps before them drew, if any. */
  const rendering = (from: number, to: number, below: Drawn | undefined, region: Rect, take: Take): void => {
    const reaches = steps.slice(from, to).flat()
    /** Pixels around a tile that the passes after the first `count` still read. */
    const beyond = (count: number) => margin(reaches.slice(count), unit)
    const around = beyond(0)
    // Smaller tiles where a tile and what is around it would not fit a texture.
    const tooLarge = (size: number) => Math.min(tileSize + 2 * around, size) > gpu.maxTexture
    const side = tooLarge(width) || tooLarge(height) ? gpu.maxTexture - 2 * around : tileSize
    if (side < 1) {
      throw new Error('The effects read too far for this size.')
    }
    const fboWidth = Math.min(side + 2 * around, width)
    const fboHeight = Math.min(side + 2 * around, height)
    // One side is kept while the other is drawn.
    const targets = Array.from({ length: apart ? 4 : 3 }, () => gpu.target(fboWidth, fboHeight))

    gl.enable(gl.SCISSOR_TEST)
    for (const planned of planTiles(region.width, region.height, side)) {
      const tile = { ...planned, x: planned.x + region.x, y: planned.y + region.y }
      const origin = [Math.max(0, tile.x - around), Math.max(0, tile.y - around)] as const
      const place = {
        ...placement(origin, width, height, crop, photo),
        // Without its picture, the backdrop is the look's color.
        u_backdrop: recipe.backdrop === 'picture' && !scene.picture ? 0 : backdrops.indexOf(recipe.backdrop),
        u_coverage: recipe.intensity.coverage,
        u_open: Number(split),
        u_unmasked: Number(apart),
      }
      let passed = from === 0 ? steps[0]!.length : 0
      /** Targets whose picture is still to be read. */
      const held = new Set<Target>()
      const run = (
        shader: string,
        textures: { input?: Target; source?: Target; reduced?: WebGLTexture; layer?: Textures },
        uniforms: Uniforms,
        {
          more = beyond(passed),
          grid = [1, 1],
        }: { /** Pixels drawn around the tile. */ more?: number; grid?: readonly [number, number] } = {},
      ) => {
        const { input, source } = textures
        const into = targets.find((each) => each !== input && each !== source && !held.has(each))!
        // Only the tile and what the later passes read of it is drawn, within the image.
        const [left, top] = [Math.max(0, tile.x - more), Math.max(0, tile.y - more)]
        gl.scissor(
          left - origin[0],
          top - origin[1],
          Math.min(width, tile.x + tile.width + more) - left,
          Math.min(height, tile.y + tile.height + more) - top,
        )
        gpu.draw(
          shader,
          into,
          [fboWidth, fboHeight],
          {
            ...scene.textures,
            ...textures.layer,
            ...(input && { u_input: input.texture }),
            ...(source && { u_source: source.texture }),
            ...(textures.reduced && { u_reduced: textures.reduced }),
          },
          { ...place, ...uniforms },
          { seed: recipe.seed, grid },
        )
        return into
      }

      /** The marks of one layer's style, over nothing. */
      const marks = (sheet: Drawable) => {
        const { style, layer, cells, frame, textures } = sheet
        const { params } = layer.style
        const passes = [
          ...style.passes.map((pass) => ({
            pass,
            params,
            uniforms: { u_coverage: layer.intensity.coverage, ...paramUniforms(style.params, params), ...timed(style.params, params) },
          })),
          ...moving,
        ]
        const reaches = passes.map(({ pass, params }) => pass.reach?.(params) ?? 0)
        return passes.reduce<Target | undefined>((input, { pass, params, uniforms }, i) => {
          return run(
            pass.shader,
            { input, layer: textures },
            { ...uniforms, ...pass.uniforms?.({ params, frame }) },
            { more: margin(reaches.slice(i + 1), unit) + beyond(passed), grid: [cells.columns, cells.rows] },
          )
        }, undefined)
      }
      /**
       * The backdrop with the lowest of `sheets` on it and the others over that. The lowest is
       * composed with the backdrop as the recipe's own style is, so that the layer above a hidden
       * one rounds as it would at the bottom.
       */
      const stack = (sheets: readonly Drawable[]) => {
        const [own, ...above] = sheets
        const { blend = 'normal', opacity = 1 } = own?.layer ?? {}
        const { backdropOpacity } = recipe
        const mixed = blend !== 'normal' || backdropOpacity !== 1 || opacity !== 1
        let image = run(
          mixed ? mixShader : composeShader,
          { input: own && marks(own), layer: own?.textures },
          {
            u_background: rgb(groundOf(recipe)).map((channel) => channel / 255),
            ...ownBackdrop(recipe, scene.picture, width, height),
            ...(mixed && { u_blend: blends.indexOf(blend), u_backdropOpacity: backdropOpacity, u_styleOpacity: opacity }),
          },
        )
        for (const sheet of above) {
          held.add(image)
          const over = run(
            overShader,
            { input: marks(sheet), source: image, layer: sheet.textures },
            { u_opacity: sheet.layer.opacity, u_blend: blends.indexOf(sheet.layer.blend) },
          )
          held.delete(image)
          image = over
        }
        return image
      }
      const drawnLayers = () => {
        if (!apart) return stack(layers)
        // The pass reads nothing before it, so it multiplies the alpha by the photo's.
        const subject = { u_scope: scopes.indexOf('subject') }
        if (scene.faded) return run(scopeShader, { input: stack(layers) }, subject)
        const outside = stack(layers.filter(({ layer }) => layer.area !== 'subject'))
        held.add(outside)
        const inside = stack(layers.filter(({ layer }) => layer.area !== 'background'))
        held.delete(outside)
        const { ends } = scene
        const mixed = run(scopeShader, { input: inside, source: outside, layer: ends && { u_mask: ends.mask } }, subject)
        return ends ? run(scopeShader, { input: mixed, layer: { u_mask: ends.photo } }, subject) : mixed
      }
      const area = { x: origin[0], y: origin[1], width: fboWidth, height: fboHeight }
      /** `image` with each of `texts` that reaches the tile laid over it. */
      const lettered = (image: Target, texts: readonly SetText[]) =>
        texts.reduce((below, set) => {
          if (!touches(set, area)) return below
          const part = overlap(set.bounds, area)
          const letters = textTexture(gpu, [set], part)
          const over = run(textShader, { source: below, layer: { u_input: letters } }, textUniforms(set, part))
          gpu.release([], [letters])
          return over
        }, image)
      /** The tile and what is around it, out of what the rendering before this one drew. */
      const taken = (below: Drawn) => {
        const { area } = below
        const [left, top] = [origin[0] - area.x, origin[1] - area.y]
        if ('target' in below) return run(cropShader, { input: below.target }, { u_from: [left, top] })
        const into = targets[0]!
        gl.bindTexture(gl.TEXTURE_2D, into.texture)
        gl.pixelStorei(gl.UNPACK_ROW_LENGTH, area.width)
        gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, left)
        gl.pixelStorei(gl.UNPACK_SKIP_ROWS, top)
        const size = [Math.min(fboWidth, area.width - left), Math.min(fboHeight, area.height - top)] as const
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, ...size, gl.RGBA, gl.UNSIGNED_BYTE, bytes(below.image.data))
        gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0)
        gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0)
        gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0)
        return into
      }
      /** The letters under the effects, as much of each pixel as their opacity leaves them. */
      const coverage = () => {
        const letters = textTexture(gpu, under, area, true)
        const covered = run(cropShader, { layer: { u_input: letters } }, { u_from: [0, 0] })
        gpu.release([], [letters])
        return covered
      }
      let image = below ? taken(below) : scene.covering ? coverage() : lettered(drawnLayers(), under)
      posts.slice(Math.max(0, from - 1), to - 1).forEach(({ step, effect }, i) => {
        const index = Math.max(0, from - 1) + i
        const result = effect.passes.reduce(
          (input, pass) => {
            passed++
            return run(
              pass.shader,
              { input, source: image, reduced: reduced[index]?.texture },
              {
                ...paramUniforms(effect.params, step.params),
                ...timed(effect.params, step.params),
                ...pass.uniforms?.({ params: step.params, frame: developed }),
              },
            )
          },
          image,
        )
        image =
          step.scope === 'all'
            ? result
            : run(scopeShader, { input: result, source: image }, { u_scope: scopes.indexOf(step.scope) })
      })
      // Only the finished image is clipped: the effects in between read it whole. After an effect
      // that draws around the subject, the mask is no longer where the image ends.
      const spills = posts.some(({ step, effect }) => step.scope !== 'subject' && effect.spills?.(step.params))
      const finished = from < to && to === steps.length
      // Layers over one another cover more of the mask's soft edge than one of them does.
      const past = (posts.length > 0 || layers.some(({ index }) => index > 0)) && !spills && !scene.uncut
      if (finished && !scene.covering && recipe.backdrop === 'transparent' && past && postCount === recipe.post.length) {
        // A subject's effect leaves what lies past the mask where it was.
        const moved = under.length > 0 && posts.some(({ step, effect }) => effect.moves && step.scope !== 'subject')
        const carried = moved ? gpu.target(fboWidth, fboHeight) : undefined
        if (carried) {
          // A drawing of its own, with the room around the tile that its own passes need.
          const into = copyInto(gpu, cropShader, carried, fboWidth, fboHeight, recipe.seed)
          drawImage(registry, { ...scene, covering: true }, width, height, recipe.post.length, tileSize, tile, (made, part, from, [x, y]) =>
            into(made, part, from, [x + tile.x - origin[0], y + tile.y - origin[1]]),
          )
          gl.enable(gl.SCISSOR_TEST)
        }
        const letters = !moved && under.length ? textTexture(gpu, under, area, true) : undefined
        const layer = carried ? { u_source: carried.texture } : letters && { u_source: letters }
        image = run(clipShader, { input: image, layer }, {})
        gpu.release(carried ? [carried] : [], letters ? [letters] : [])
      }
      // Also where no step is left to draw, over a picture that had to be drawn smaller.
      if (to === steps.length && !scene.covering && postCount === recipe.post.length) image = lettered(image, over)

      take(image, tile, [tile.x - origin[0], tile.y - origin[1]], [planned.x, planned.y])
    }
    gl.disable(gl.SCISSOR_TEST)
    gpu.release(targets, [])
  }

  // Around a tile the passes draw what later passes read of it, which the tiles beside it draw
  // too. So a chain that reaches far is drawn in one rendering after another, each with less around
  // its tiles. An image in one tile has nothing around it.
  const tiled = Math.max(width, height) > Math.min(tileSize, gpu.maxTexture)
  // Three eighths of a texture around a tile leave a quarter of it for the tile.
  const limit = Math.floor(Math.min(tileSize / 4, (gpu.maxTexture * 3) / 8))
  // A step that reads too far to leave room for a tile cannot be drawn at this size in any
  // number of renderings. It and what lies under it are drawn smaller, as large as it allows.
  const room = (gpu.maxTexture * 7) / 16
  const far =
    Math.max(width, height) > gpu.maxTexture ? steps.findLastIndex((step) => margin(step, unit) > room) : -1
  const given = far < 0 ? scene.base : undefined
  const first = given ? 1 : far + 1
  const starts = tiled ? cuts(steps.slice(first), unit, limit).map((start) => start + first) : []
  const bounds = [first, ...starts, steps.length]
  // From the last rendering back: each draws what the ones after it read of the region.
  const areas = [region]
  for (let i = bounds.length - 2; i > 0; i--) {
    const around = margin(steps.slice(bounds[i], bounds[i + 1]).flat(), unit)
    areas.unshift(grown(areas[0]!, around, width, height))
  }
  let drawn: Drawn | undefined = given && { ...given(width, height), lent: true }
  if (far >= 0) {
    // Each pass reads two pixels more than its reach, which the smaller size does not shrink.
    const longest = Math.floor((unit * (room - 2 * steps[far]!.length)) / margin(steps[far]!, unit))
    const small = fitSize({ width, height }, longest)
    const image = new ImageData(small.width, small.height)
    // The titles over the picture wait for its full size, where they are sharp.
    const early = { ...scene, texts: scene.texts.filter(({ text }) => !laidLast(text)) }
    drawImage(registry, early, small.width, small.height, far, tileSize, { x: 0, y: 0, ...small }, readInto(gpu, image))
    drawn = { area: areas[0]!, image: enlarged(image, width, height, areas[0]!) }
  }
  areas.forEach((area, i) => {
    const below = drawn
    if (i === areas.length - 1) {
      rendering(bounds[i]!, bounds[i + 1]!, below, area, take)
    } else if (Math.max(area.width, area.height) <= gpu.maxTexture) {
      const target = gpu.target(area.width, area.height)
      rendering(bounds[i]!, bounds[i + 1]!, below, area, copyInto(gpu, cropShader, target, area.width, area.height, recipe.seed))
      drawn = { area, target }
    } else {
      const image = new ImageData(area.width, area.height)
      rendering(bounds[i]!, bounds[i + 1]!, below, area, readInto(gpu, image))
      drawn = { area, image }
    }
    if (below && 'target' in below && !below.lent) gpu.release([below.target], [])
  })
  gpu.release(
    reduced.filter((each) => each !== undefined),
    [],
  )
}

/** The frame as adjusted, and with face detail, and what they were made from. */
interface Developed {
  ready: Prepared
  settings: string
  adjusted: Bitmap
  faces: readonly Face[] | undefined
  faceDetail: number
  frame: Bitmap
  /** The frame without the changes of light, when there are any. */
  tonesOf: Bitmap | undefined
}

interface Drawing {
  picture: Bitmap | undefined
  gpu: Gpu
  recipe: Recipe
  layers: readonly LayerStatus[]
  texts: readonly Lettering[]
  /** The frame as far as the subject goes: the cut photo, with the texts in it. */
  subject(): Bitmap
  /**
   * Makes a layer's cells from the photo. `cut` says that they are cut along the mask where
   * subject and background layers meet, so their marks may reach past it.
   */
  sheet(layer: LayerStatus, cut: boolean, marked?: boolean): Sheet
  ready: Prepared
  upload: Upload
}

function checkRegion({ x, y, width, height }: Rect, imageWidth: number, imageHeight: number): void {
  const inside =
    [x, y, width, height].every(Number.isInteger) &&
    Math.min(x, y) >= 0 &&
    Math.min(width, height) >= 1 &&
    Math.max(width, height) <= maxSize &&
    x + width <= imageWidth &&
    y + height <= imageHeight
  if (!inside) throw new Error('The region must be whole pixels inside the image.')
}

/**
 * The frames made of a photo, kept for the next rendering. Layers of the subject read the cut
 * photo and the others the whole one, and each kind is kept on its own.
 */
function createFrames(registry: Registry, store: Store) {
  let prepared: Prepared | undefined
  // By owner. Owners whose settings make the same frame share it.
  const developments = new Map<string | undefined, Developed>()
  const letterings = new Map<string | undefined, Lettered & { from: Bitmap; texts: string }>()
  let unlit: { ready: Prepared; key: string; faces: Photo['faces']; frame: Bitmap } | undefined

  // Preparing the frame is the slow part, and most changes keep the photo and crop.
  function reuse(photo: Photo): Prepared {
    const last = prepared?.photo
    const same =
      last &&
      last.image === photo.image &&
      last.mask === photo.mask &&
      JSON.stringify(last.crop) === JSON.stringify(photo.crop)
    // The background picture is no part of the portrait, which is kept while the photo is.
    const { picture: _, ...portrait } = photo
    if (!same) release()
    prepared = same ? prepared! : prepare({ ...portrait, ...(photo.crop && { crop: { ...photo.crop } }) })
    // What was kept of the photo before would otherwise stay until a light setting is used again.
    if (unlit && unlit.ready !== prepared) {
      store.release(unlit.frame)
      unlit = undefined
    }
    return prepared
  }

  // Reading the adjusted frame back and bringing out the faces is slow, and a change of style,
  // color or effect needs neither.
  function develop(
    current: Gpu,
    ready: Prepared,
    recipe: Recipe,
    faces: Photo['faces'],
    mask: WebGLTexture,
    owner: string | undefined,
  ): Developed {
    const { faceDetail } = recipe
    const settings = JSON.stringify([recipe.adjust, recipe.seed])
    const made = [developments.get(owner), ...developments.values()].filter(
      (each): each is Developed => each?.ready === ready && each.settings === settings,
    )
    const shared = made.find((each) => each.faces === faces && each.faceDetail === faceDetail)
    if (shared) {
      keep(owner, shared)
      return shared
    }
    const last = made[0]
    const adjusted = last?.adjusted ?? adjust(current, registry, recipe, ready, mask)
    const frame = enhanceFaces(adjusted, faces ?? [], ready.crop, faceDetail)
    const tonesOf = withoutLight(current, ready, recipe, faces, mask)
    const developed = { ready, settings, adjusted, faces, faceDetail, frame, tonesOf }
    keep(owner, developed)
    return developed
  }

  /** Lets go of what was kept for a frame that no owner has any more. */
  function keep(owner: string | undefined, developed: Developed | undefined): void {
    const last = developments.get(owner)
    if (developed) developments.set(owner, developed)
    else developments.delete(owner)
    if (!last || [...developments.values()].some((each) => each.frame === last.frame)) return
    store.release(last.frame)
    for (const [each, { from }] of letterings) if (from === last.frame) unletter(each)
  }

  function unletter(owner: string | undefined): void {
    const last = letterings.get(owner)
    letterings.delete(owner)
    if (last && ![...letterings.values()].includes(last)) store.release(last.frame)
  }

  // A slider of light leaves this frame as it is, so it is kept while one is dragged.
  function withoutLight(
    current: Gpu,
    ready: Prepared,
    recipe: Recipe,
    faces: Photo['faces'],
    mask: WebGLTexture,
  ): Bitmap | undefined {
    const lights = registry.adjustments.filter((effect) => effect.light).flatMap((effect) => effect.params)
    if (lights.every((param) => recipe.adjust[param.id] === param.default)) return
    const usual = Object.fromEntries(lights.map((param) => [param.id, param.default]))
    const look = { ...recipe, adjust: { ...recipe.adjust, ...usual } }
    const key = JSON.stringify([look.adjust, look.seed, look.faceDetail])
    if (unlit?.ready === ready && unlit.key === key && unlit.faces === faces) return unlit.frame
    if (unlit) store.release(unlit.frame)
    const adjusted = adjust(current, registry, look, ready, mask)
    unlit = { ready, key, faces, frame: enhanceFaces(adjusted, faces ?? [], ready.crop, look.faceDetail) }
    return unlit.frame
  }

  /** A developed frame with the texts that are part of the photo painted on it. */
  function letter(from: Bitmap, texts: readonly Lettering[], owner: string | undefined): Lettered {
    const written = JSON.stringify(texts.map(({ text }) => text))
    const shared = [...letterings.values()].find((each) => each.from === from && each.texts === written)
    if (shared && letterings.get(owner) === shared) return shared
    // The cells kept for the frame this one replaces would only take up room.
    unletter(owner)
    const lettered = shared ?? { from, texts: written, ...letterInto(from, texts) }
    letterings.set(owner, lettered)
    return lettered
  }

  function release(): void {
    for (const owner of [...letterings.keys()]) unletter(owner)
    for (const owner of [...developments.keys()]) keep(owner, undefined)
  }

  return {
    letter,
    reuse,
    develop,
    release,
    /** Lets go of the frames that this owner alone had. */
    disown(owner: string): void {
      unletter(owner)
      keep(owner, undefined)
    },
    /** Drops the frames of a photo other than this one, which would otherwise stay. */
    forget(image: Bitmap): void {
      if (!prepared || prepared.photo.image === image) return
      release()
      if (unlit) store.release(unlit.frame)
      prepared = unlit = undefined
    },
  }
}

export function createRenderer(registry: Registry) {
  const store = createStore(keptBytes)
  const kept: Kept = { store, cellsOf: createCellCache(store) }
  let gpu: Gpu | undefined
  const newSource = (): Source => ({ cut: createFrames(registry, store), whole: createFrames(registry, store) })
  let main = newSource()
  let picture: { gpu: Gpu; image: Bitmap; softness: number; texture: WebGLTexture } | undefined
  let below: Below | undefined
  /** When the last picture for the screen began to be drawn. */
  let began = 0

  function context(): Gpu {
    if (!gpu || gpu.gl.isContextLost()) gpu = createGpu()
    return gpu
  }

  // A background picture can be large, so it is let go of when the photo comes without it.
  function forgetPicture(image: Bitmap | undefined) {
    if (!picture || picture.image === image) return
    if (picture.gpu === gpu) gpu.release([], [picture.texture])
    picture = undefined
  }

  function letGoUpload({ uploaded }: Source): void {
    // What a lost context held went with it.
    if (uploaded && uploaded.gpu === gpu) gpu.release([], [uploaded.mask, uploaded.original, uploaded.ends?.photo, uploaded.ends?.mask])
  }

  function upload(current: Gpu, photo: Photo, source: Source): Upload {
    const { uploaded } = source
    if (uploaded?.gpu !== current || uploaded.photo.image !== photo.image || uploaded.photo.mask !== photo.mask) {
      letGoUpload(source)
      source.uploaded = { gpu: current, photo, mask: maskTexture(current, photo) }
    }
    return source.uploaded!
  }

  function pictureTexture(current: Gpu, image: Bitmap, softness: number): WebGLTexture {
    if (picture?.gpu === current && picture.image === image && picture.softness === softness) return picture.texture
    if (picture?.gpu === current) current.release([], [picture.texture])
    let texture: WebGLTexture
    if (softness) {
      const small = softened(image, softness, current.maxTexture)
      texture = current.texture('RGBA8', small.width, small.height, bytes(small.data), {
        filter: current.gl.LINEAR,
        mipmaps: true,
      })
    } else {
      texture = photoTexture(current, image)
    }
    picture = { gpu: current, image, softness, texture }
    return texture
  }

  /**
   * Runs `work`, and again on a new context when the graphics context is lost during it. `inPhoto`
   * leaves out the texts laid over the picture, for output that has no use for them.
   */
  async function draw<T>(
    given: Photo,
    input: Recipe,
    work: (drawing: Drawing) => T,
    {
      longest,
      inPhoto = false,
      owner,
      phase,
      source = main,
    }: { longest?: number | undefined; inPhoto?: boolean; owner?: string | undefined; phase?: number | undefined; source?: Source | undefined } = {},
  ): Promise<T> {
    const { cut, whole } = source
    const photo = turnedPhoto(given, longest)
    forgetPicture(photo.picture)
    const recipe = parseRecipe(input, registry)
    const layers = layersOf(recipe, photo)
    const fonts = await Promise.all(
      layers.map(async ({ layer }) => ({ face: fontById(layer.font), font: await loadFont(fontById(layer.font)) })),
    )
    const texts = await loadLettering(inPhoto ? recipe.texts?.filter((text) => text.into) : recipe.texts)
    const into = texts.filter(({ text }) => text.into)
    const ready = cut.reuse(photo)
    whole.forget(photo.image)
    for (let attempt = 1; ; attempt++) {
      const current = context()
      try {
        const held = upload(current, ready.photo, source)
        /** Without `marked` the grid has its size alone, and the layer's characters are not looked at. */
        const sheet = (status: LayerStatus, cutLater: boolean, marked = true): Sheet => {
          const { index, layer } = status
          // Without a mask the cut photo is the whole one.
          const uncut = photo.mask !== undefined && layer.area !== 'subject'
          const from = uncut ? whole : cut
          const own = uncut ? whole.reuse({ ...photo, mask: undefined, foreground: undefined }) : ready
          const developed = from.develop(current, own, recipe, photo.faces, held.mask, owner)
          const { adjusted } = developed
          const inked = into.length ? from.letter(developed.frame, into, owner) : undefined
          const frame = inked?.frame ?? developed.frame
          // The tones are stretched over the photo, so that a text does not change its look.
          const tonesOf = developed.tonesOf ?? (inked && developed.frame)
          const style = registry.styles.find((each) => each.id === layer.style.id)!
          const view = { ...recipe, style: layer.style, font: layer.font, intensity: layer.intensity, color: layer.color }
          const { face, font } = fonts[index]!
          // A subject layer is cut along the mask where it meets a background layer.
          const meets = cutLater && !uncut && splits(layers, photo)
          let cells: CellGrid
          if (marked) {
            cells = styleCells(style, view, own.crop, frame, adjusted, tonesOf, font, face, current.maxTexture, phase, kept, index, meets, owner)
          } else {
            const { columns, rows } = style.grid(layer.style.params, own.crop.height / own.crop.width, current.maxTexture)
            cells = createCellGrid(columns, rows)
          }
          return { ...status, style, cells, frame, coverage: inked?.coverage }
        }
        const subject = () => {
          if (!into.length) return ready.frame
          return cut.letter(cut.develop(current, ready, recipe, photo.faces, held.mask, owner).frame, into, owner).frame
        }
        return work({ gpu: current, recipe, layers, sheet, subject, ready, upload: held, picture: photo.picture, texts })
      } catch (error) {
        const lost = current.gl.isContextLost()
        // What a failed rendering made is freed with its context.
        current.gl.getExtension('WEBGL_lose_context')?.loseContext()
        gpu = undefined
        if (!lost || attempt > 1) throw error
      }
    }
  }

  async function paint<T>(
    photo: Photo,
    input: Recipe,
    { size, tileSize = 1024, region, preview, owner, phase }: RenderOptions,
    output: (scene: Scene, region: Rect, run: (take: Take) => void) => T,
    source: Source = main,
  ): Promise<T> {
    const largest = region ? 8 * maxSize : maxSize
    if (!Number.isInteger(size) || size < 1 || size > largest) {
      throw new Error(`The size must be a whole number from 1 to ${largest}.`)
    }
    if (!Number.isInteger(tileSize) || tileSize < 1) {
      throw new Error('The tile size must be a positive whole number.')
    }
    if (phase !== undefined && !(phase >= 0 && phase <= 1)) {
      throw new Error('The phase must be from 0 to 1.')
    }
    return draw(
      photo,
      input,
      ({ gpu, recipe, layers, sheet, ready, upload, picture, texts }) => {
        const { width, height } = fitSize(source.shape ?? ready.crop, size)
        if (region) checkRegion(region, width, height)
        // The recipe's own frame and grid are part of a rendering even when its layer is not drawn.
        const bottom = sheet(layers[0]!, true, shows(layers[0]!))
        const sheets = layers.filter(shows).map((each) => (each.index ? sheet(each, true) : bottom))
        const masked = ready.photo.mask !== undefined
        const split = splits(layers, ready.photo)
        const uncut = masked && sheets.some(({ layer }) => layer.area !== 'subject')
        // Masked one by one, subject layers would show through one another along the mask.
        const subjects = sheets.filter(({ layer }) => layer.area === 'subject').length
        // A photo's own alpha is its mask without a cutout, which must not cut each layer alone.
        const faded = !masked && recipe.backdrop === 'transparent' && sheets.length > 1 && hasAlpha(ready.photo.image)
        const whole = sheets.some(({ layer }) => layer.area === 'all')
        const ends =
          masked && whole && recipe.backdrop === 'transparent' && hasAlpha(ready.photo.image)
            ? (upload.ends ??= { photo: alphaTexture(gpu, ready.photo.image), mask: alphaTexture(gpu, maskAlpha(ready.photo)) })
            : undefined
        const apart =
          split || faded || (masked && recipe.backdrop === 'transparent' && (subjects > 1 || (!!ends && sheets.length > 1)))
        const own: Textures = {}
        const made: Textures[] = []
        // A style that takes the whole photo sees no mask.
        // Such a layer still ends where the photo's own alpha does.
        const open = uncut ? { u_mask: ends?.photo ?? (own.u_mask = gpu.texture('R8', 1, 1, new Uint8Array([255]))) } : undefined
        const drawable = sheets.map((each): Drawable => {
          const { cells, layer, index } = each
          const textures = cellTextures(gpu, cells, height / width, fontById(layer.font))
          made.push(textures)
          const whole = masked && layers[index]!.layer.area !== 'subject'
          return { ...each, textures: { ...textures, ...(whole && open) } }
        })
        const { frame, cells } = bottom
        if (recipe.backdrop === 'blurred') {
          const small = fitSize(ready.crop, Math.round(blurredSize / recipe.backdropSoftness))
          const name = `blurred ${small.width}×${small.height}`
          let image = store.get<Bitmap>(frame, name)
          if (!image) {
            image = blur(premultiply(resample(ready.photo.image, small.width, small.height, ready.crop)))
            store.set(frame, name, image, image.data.byteLength)
          }
          own.u_blurred = gpu.texture('RGBA8', small.width, small.height, bytes(image.data), { filter: gpu.gl.LINEAR })
        }
        const { u_mask: _, ...backdrop } = own
        const textures: Textures = { u_mask: upload.mask, ...backdrop }
        if (bottom.coverage) {
          const { width, height } = bottom.frame
          textures.u_letters = own.u_letters = gpu.texture('R8', width, height, bottom.coverage, { filter: gpu.gl.LINEAR })
        }
        if (recipe.backdrop === 'original') {
          textures.u_photo = upload.original ??= photoTexture(gpu, ready.photo.image)
        }
        if (recipe.backdrop === 'picture' && picture) {
          textures.u_picture = pictureTexture(gpu, picture, recipe.backdropPicture.softness)
        }
        const scene: Scene = {
          picture,
          gpu,
          recipe,
          phase,
          layers: drawable,
          split,
          apart,
          faded,
          // One layer alone is ended as it is drawn.
          ...(ends && apart && { ends }),
          uncut,
          texts,
          cells,
          frame,
          crop: ready.crop,
          photo: ready.photo.image,
          textures,
        }
        const part = region ?? { x: 0, y: 0, width, height }
        const result = output(scene, part, (take) => {
          drawImage(registry, scene, width, height, recipe.post.length, tileSize, part, take)
          // Once all tiles are drawn: an error stays recorded until it is asked for.
          gpu.check(`a picture of ${width}×${height}px`)
        })
        gpu.release([], [own, ...made].flatMap((each) => Object.values(each)))
        return result
      },
      { longest: preview ? size : undefined, owner, phase, source },
    )
  }

  /** Somewhere to draw `area`, and how its tiles get there. */
  function stageFor(gpu: Gpu, area: Rect, seed: number): { drawn: Stage; take: Take } {
    if (Math.max(area.width, area.height) > Math.min(onCard, gpu.maxTexture)) {
      const image = new ImageData(area.width, area.height)
      return { drawn: { area, image }, take: readInto(gpu, image) }
    }
    const target = gpu.target(area.width, area.height)
    return { drawn: { area, target }, take: copyInto(gpu, cropShader, target, area.width, area.height, seed) }
  }

  /** Draws a picture over `area` of the output, tile by tile. */
  function place({ image, photo, at, drawn: size }: Placed, area: Rect): Stage {
    const current = context()
    const { gl } = current
    const held = photo && upload(current, photo, main)
    const texture = held ? (held.original ??= photoTexture(current, image)) : photoTexture(current, image)
    const side = 1024
    const targets: Target[] = []
    let drawn: Stage | undefined
    let whole = false
    try {
      const staged = stageFor(current, area, 1)
      drawn = staged.drawn
      const target = current.target(Math.min(side, area.width), Math.min(side, area.height))
      targets.push(target)
      for (const part of planTiles(area.width, area.height, side)) {
        const uniforms = { u_origin: [area.x + part.x, area.y + part.y], u_at: at, u_drawn: size }
        current.draw(placeShader, target, [part.width, part.height], { u_photo: texture }, uniforms, { seed: 1, grid: [1, 1] })
        gl.enable(gl.SCISSOR_TEST)
        staged.take(target, part, [0, 0], [part.x, part.y])
        gl.disable(gl.SCISSOR_TEST)
      }
      current.check(`a picture of ${area.width}×${area.height}px`)
      whole = true
      return drawn
    } finally {
      // A drawing that failed is no one's to release.
      if (!whole && drawn && 'target' in drawn) targets.push(drawn.target)
      current.release(targets, held ? [] : [texture])
    }
  }

  const merger = createMerger<Source>({
    registry,
    context,
    paint: (photo, recipe, options, source) =>
      paint(
        photo,
        recipe,
        renderOptions(options),
        ({ gpu, recipe }, area, run) => {
          const { drawn, take } = stageFor(gpu, area, recipe.seed)
          run(take)
          return drawn
        },
        source,
      ),
    effects: (photo, input, { size, tileSize, region, preview, phase }, base) =>
      draw(
        photo,
        input,
        ({ gpu, recipe, layers, sheet, ready, upload, texts }) => {
          const { width, height } = fitSize(ready.crop, size)
          const { cells, frame } = sheet(layers[0]!, false, false)
          const scene: Scene = {
            picture: undefined,
            gpu,
            recipe,
            phase,
            layers: [],
            split: false,
            apart: false,
            faded: false,
            // The picture ends where what it is made of did.
            uncut: true,
            texts,
            cells,
            frame,
            crop: ready.crop,
            photo: ready.photo.image,
            textures: { u_mask: upload.mask },
            base,
          }
          const area = region ?? { x: 0, y: 0, width, height }
          const { drawn, take } = stageFor(gpu, area, recipe.seed)
          drawImage(registry, scene, width, height, recipe.post.length, tileSize, area, take)
          gpu.check(`a picture of ${width}×${height}px`)
          return drawn
        },
        { longest: preview ? size : undefined, phase },
      ),
    matte: (photo, input, mask, { size, preview }, source) =>
      draw(
        photo,
        input,
        ({ layers, sheet, ready }) => {
          const whole = sheet({ ...layers[0]!, layer: { ...layers[0]!.layer, area: 'all' } }, false, false)
          return matteOf(mask, ready.frame, whole.frame)
        },
        { longest: preview ? size : undefined, source },
      ),
    developed: (photo, input, { preview }, source = main) =>
      draw(
        photo,
        input,
        ({ gpu, recipe, ready, upload }) => {
          const own = source.whole.reuse({ ...ready.photo, mask: undefined, foreground: undefined })
          return source.whole.develop(gpu, own, recipe, ready.photo.faces, upload.mask, undefined).frame
        },
        { longest: preview ? readSize : undefined, source },
      ),
    place,
    source: (shape) => ({ ...newSource(), shape }),
    drop: (source) => {
      source.cut.release()
      source.whole.release()
      letGoUpload(source)
    },
    forget: (owner) => disown(owner),
  })

  const renderOptions = ({ size, tileSize, region, preview, phase, owner }: SideOptions): RenderOptions => ({
    size,
    tileSize,
    ...(region && { region }),
    ...(preview && { preview }),
    ...(phase !== undefined && { phase }),
    ...(owner !== undefined && { owner }),
  })

  function disown(owner: string): void {
    main.cut.disown(owner)
    main.whole.disown(owner)
    store.discard((name) => name.startsWith(cellsNamed(owner)))
  }

  const given = (photo: Photo) => (name: string) => photo.pictures !== undefined && Object.hasOwn(photo.pictures, name)

  /**
   * What draws an input: the steps of a graph or of a merged picture, or the recipe itself where it
   * can be drawn alone. A graph that a recipe can say is drawn as that recipe. `limited` marks a
   * graph of its own, which is refused where it would hold too much memory; a recipe is always drawn.
   */
  function resolve(photo: Photo, input: Picturable, { sides }: RenderOptions): { plan: Plan; limited?: boolean } | { recipe: Recipe } {
    if (sides) merger.retain(sides)
    let recipe: AnyRecipe
    let self = sides?.self
    if (isGraph(input)) {
      const read = (each: unknown) => parseRecipe(each, registry)
      const graph = parseGraph(input, registry, read)
      const plan = compile(graph, registry, read, given(photo))
      const said = recipeOfPlan(plan, registry, read, graph.nodes.map(({ id }) => id))
      if (!said) return { plan, limited: true }
      recipe = said
      self = plan.out.id
    } else {
      recipe = input
    }
    if (isMerged(recipe)) return { plan: planOfMerged(recipe) }
    if (!sides || self === undefined) return { recipe }
    const out: Plan['out'] = { kind: 'look', id: self, recipe: parseRecipe(recipe, registry) }
    return { plan: { out, seconds: secondsIn(recipe), left: [] } }
  }

  async function mergedPicture<T>(
    photo: Photo,
    { plan, limited }: { plan: Plan; limited?: boolean },
    { size, tileSize = 1024, region, preview, phase, sides }: RenderOptions,
    take: (drawn: Stage) => T,
  ): Promise<T> {
    const options = { size, tileSize, region, preview, phase }
    if (limited) await merger.check(photo, plan, options)
    return merger.draw(photo, plan, options, sides, take)
  }

  /** The part that was asked for of a drawing that may hold more around it. */
  function cropped(image: ImageData, { area }: Stage, region: Rect | undefined): ImageData {
    if (!region || (area.width === region.width && area.height === region.height)) return image
    const part = new ImageData(region.width, region.height)
    for (let y = 0; y < region.height; y++) {
      const at = ((region.y - area.y + y) * area.width + region.x - area.x) * 4
      part.data.set(image.data.subarray(at, at + region.width * 4), y * region.width * 4)
    }
    return part
  }

  /** How many pictures for the screen have been asked for, so that only the newest is kept. */
  let asked = 0

  function letGo(picture: Below | undefined) {
    // What a lost context held went with it.
    if (picture && picture.gpu === gpu) picture.gpu.release([picture.target], [])
  }

  function forgetBelow() {
    letGo(below)
    below = undefined
  }

  const shown = (photo: Photo, input: Recipe, options: RenderOptions) =>
    paint(photo, input, options, ({ gpu, recipe }, region, run) => {
      began = performance.now()
      run(showOn(gpu, region, recipe.seed))
      return (gpu.gl.canvas as OffscreenCanvas).transferToImageBitmap()
    })

  /**
   * As `shown`, but with the picture below the texts that are laid last kept in a texture, so
   * that changing only those draws no layer and no effect again.
   */
  async function lettered(photo: Photo, input: Recipe, options: RenderOptions, attempt = 1): Promise<ImageBitmap> {
    const turn = ++asked
    const recipe = parseRecipe(input, registry)
    const texts = recipe.texts?.filter(leavesMark) ?? []
    const last = texts.filter(laidLast)
    // A picture no texture can hold is drawn in tiles, and none of it is kept.
    if (!last.length || options.region || options.size > context().maxTexture) {
      forgetBelow()
      return shown(photo, recipe, options)
    }
    const lettering = await loadLettering(last)
    const rest = { ...recipe, texts: texts.filter((text) => !laidLast(text)) }
    const key = JSON.stringify([rest, options.size, options.tileSize, options.preview, options.phase, photo.crop, photo.turn])
    const parts = [photo.image, photo.mask, photo.faces, photo.picture, photo.foreground]
    const same = below?.gpu === gpu && below?.key === key && below.parts.every((part, i) => part === parts[i])
    let under = same && !below!.gpu.gl.isContextLost() ? below : undefined
    const kept = under !== undefined
    if (!under) {
      // Before the new one is drawn, which other drawings may overlap: none may find a released one.
      forgetBelow()
      under = await paint(photo, rest, options, ({ gpu, recipe }, region, run): Below => {
        began = performance.now()
        const { width, height } = region
        const target = gpu.target(width, height)
        run(copyInto(gpu, cropShader, target, width, height, recipe.seed))
        return { gpu, key, parts, target, width, height }
      })
    }
    try {
      if (kept) began = performance.now()
      const picture = showOver(under, lettering, recipe.seed)
      if (turn !== asked) {
        if (under !== below) letGo(under)
      } else if (under !== below) {
        forgetBelow()
        below = under
      }
      return picture
    } catch (error) {
      if (!under.gpu.gl.isContextLost() || attempt > 1) throw error
      below = undefined
      return lettered(photo, input, options, attempt + 1)
    }
  }

  return {
    /** The current context, replaced after a loss. */
    get context(): WebGL2RenderingContext {
      return context().gl
    },

    /** The recipe with every setting filled in, as a rendering reads it. */
    parse: (input: Recipe): Recipe => parseRecipe(input, registry),

    /**
     * The cell grid of one layer alone, for text and SVG output: 0 is the recipe's own style.
     * `cut` is for output that cuts the layers along the mask itself, as the picture does where
     * subject and background layers meet. Without it, the cells are those in sight: a background
     * layer has none where the subject is.
     */
    cells(
      photo: Photo,
      input: Recipe,
      layer = 0,
      { cut: cutLater = false, phase }: { cut?: boolean; phase?: number | undefined } = {},
    ): Promise<CellGrid> {
      return draw(photo, input, ({ recipe, layers, sheet, subject, ready }) => {
        const found = layers[layer]
        if (!found) throw new Error(`The recipe has no layer ${layer}.`)
        const { cells } = sheet(found, cutLater)
        if (!cutLater && ready.photo.mask && found.layer.area === 'background') {
          const { data } = resample(subject(), cells.columns, cells.rows)
          for (let cell = 0; cell < cells.coverage.length; cell++) if (data[cell * 4 + 3]! >= 128) cells.coverage[cell] = 0
        }
        const seconds = recipe.motion?.seconds ?? loopSeconds.default
        return (recipe.motion?.effects ?? []).reduce((grid, { id, params }) => {
          const effect = registry.motion.find((each) => each.id === id)!
          const time = timeOf(effect.params, params, phase, seconds)
          return time.u_moving && effect.cells ? effect.cells(grid, params, time, recipe.seed) : grid
        }, cells)
      }, { inPhoto: true, phase })
    },

    async render(photo: Photo, input: Picturable, options: RenderOptions): Promise<Rendering> {
      const resolved = resolve(photo, input, options)
      if ('plan' in resolved) {
        const image = await mergedPicture(photo, resolved, options, (drawn) => cropped(merger.read(drawn), drawn, options.region))
        return { image, cells: createCellGrid(1, 1) }
      }
      const { recipe } = resolved
      return paint(photo, recipe, options, (scene, region, run) => {
        const image = new ImageData(region.width, region.height)
        run(readInto(scene.gpu, image))
        return { image, cells: scene.cells }
      })
    },

    /**
     * The same picture for the screen, which is never read back: it stays on the GPU.
     */
    async renderBitmap(photo: Photo, input: Picturable, options: RenderOptions): Promise<ImageBitmap> {
      const resolved = resolve(photo, input, options)
      if ('recipe' in resolved) return lettered(photo, resolved.recipe, options)
      const turn = ++asked
      forgetBelow()
      const shown = await mergedPicture(photo, resolved, options, (drawn) => {
        if (turn === asked) began = performance.now()
        const { region } = options
        if ('image' in drawn) return createImageBitmap(cropped(drawn.image, drawn, region))
        const gpu = context()
        const { area } = drawn
        const part = region ?? area
        showOn(gpu, part, 1)(drawn.target, { x: 0, y: 0, width: part.width, height: part.height }, [part.x - area.x, part.y - area.y], [0, 0])
        return (gpu.gl.canvas as OffscreenCanvas).transferToImageBitmap()
      })
      return shown
    },

    /**
     * How long the graphics processor took over the last picture for the screen, in ms, told once
     * it has finished, without keeping this thread while it has not.
     */
    async finished(): Promise<number> {
      const gl = gpu?.gl
      if (gl) {
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)!
        gl.flush()
        while (gl.clientWaitSync(sync, 0, 0) === gl.TIMEOUT_EXPIRED) await new Promise((resolve) => setTimeout(resolve, 2))
        gl.deleteSync(sync)
      }
      return performance.now() - began
    },

    /** The most bytes that the drawings of a graph or a merged picture take at once, at a size. */
    async cost(photo: Photo, input: Picturable, { size, tileSize = 1024, preview }: RenderOptions): Promise<number> {
      const resolved = resolve(photo, input, { size })
      return 'plan' in resolved ? merger.cost(photo, resolved.plan, { size, tileSize, preview }) : 0
    },

    /** The bytes of samples and cells that are kept for the next rendering. */
    get keptBytes(): number {
      return store.bytes
    },

    /** Where the second input of a merge shows, over this photo. */
    matte(photo: Photo, picture: MergedRecipe, mask: MergeMask): Promise<Matte> {
      const { adjust, faceDetail } = picture
      return merger.matte(photo, planOfMerged(picture), { settings: mask, adjust, faceDetail })
    },

    /** The bytes of the drawings of merged pictures' nodes that are kept. */
    get keptSideBytes(): number {
      return merger.bytes
    },

    /** Lets go of what was kept for an owner's picture, which will not be drawn again. */
    forget: disown,

    dispose(): void {
      merger.clear()
      gpu?.gl.getExtension('WEBGL_lose_context')?.loseContext()
      gpu = undefined
      main = newSource()
      picture = undefined
      below = undefined
      asked++
      store.clear()
    },
  }
}

export type Renderer = ReturnType<typeof createRenderer>
