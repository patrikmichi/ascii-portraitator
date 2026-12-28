import type { Mask } from '../masking/types'
import { leaveOut } from './coverage'
import { enhanceFaces } from '../portrait/detail'
import type { Face } from '../portrait/types'
import type { Bitmap, Rect } from './bitmap'
import { createCellCache } from './cellCache'
import { createPainter, detectSwatches, rgb, type Rgb } from './color'
import type { CellContext, Param, Params, Pass, Registry, StyleEffect } from './effect'
import { drawAtlas, fontById, loadFont, type Font, type LoadedFont } from './font'
import { checkCrop, fitSize, maxSize } from './geometry'
import { createGpu, type Gpu, type Target, type Textures, type Uniforms } from './gpu'
import type { CellGrid } from './grid'
import { backdrops, blends, parseRecipe, RecipeError, scopes, type Recipe } from './recipe'
import { averaged, blur, premultiply, resample } from './sample'
import { zoneCoverage } from './shapeMatch'
import { alphaShader, clipShader, composeShader, mixShader, premultiplyShader, presentShader, scopeShader } from './shaders'
import { createStore, type Store } from './store'
import { margin, planTiles } from './tiles'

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
  /** Faces in the image's pixels, whose features `faceDetail` brings out. */
  faces?: readonly Face[]
}

export interface RenderOptions {
  /** Longest edge of the image, at most 8192. */
  size: number
  /** Longest edge of the pieces the image is drawn in, a positive whole number. */
  tileSize?: number
  /**
   * Draws this part of the image alone, in its pixels. The image of `size` may then be larger
   * than can be drawn whole.
   */
  region?: Rect
}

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

/** Everything about one rendering that does not depend on the output size. */
interface Scene {
  gpu: Gpu
  recipe: Recipe
  style: StyleEffect
  cells: CellGrid
  frame: Bitmap
  crop: Rect
  photo: Bitmap
  textures: Textures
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

function cutout({ image, mask }: Photo): Bitmap {
  if (!mask) return image
  if (mask.width !== image.width || mask.height !== image.height || mask.data.length !== image.width * image.height) {
    throw new Error('The mask does not have the size of the photo.')
  }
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

/** Runs the adjustments over the frame. Each one gets and leaves the frame's alpha. */
function adjust(gpu: Gpu, registry: Registry, recipe: Recipe, { crop, frame, photo }: Prepared, mask: WebGLTexture, quick: boolean): Bitmap {
  if (!registry.adjustments.some((effect) => effect.passes.length)) return frame
  const { gl } = gpu
  const { width, height } = frame
  const source = gpu.texture('RGBA8', width, height, bytes(frame.data))
  const targets = [gpu.target(width, height), gpu.target(width, height), gpu.target(width, height)]
  const place = placement([0, 0], width, height, crop, photo.image)
  let current: WebGLTexture = source
  for (const effect of registry.adjustments) {
    if (!effect.passes.length) continue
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
  gpu.check('the adjustments', quick ? `adjust ${width}×${height}` : undefined)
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

interface Kept {
  store: Store
  cellsOf: ReturnType<typeof createCellCache>
}

function styleCells(
  style: StyleEffect,
  recipe: Recipe,
  crop: Rect,
  frame: Bitmap,
  /** The frame before face detail, which the detected colors are taken from. */
  colors: Bitmap,
  font: LoadedFont,
  face: Font,
  limit: number,
  { store, cellsOf }: Kept,
): CellGrid {
  const { params } = recipe.style
  const characters = [...(style.characters?.(params) ?? '')]
  const missing = characters.find((character) => !font.has(character.codePointAt(0)!))
  if (missing !== undefined) {
    throw new RecipeError('style.params', `the font has no character ${JSON.stringify(missing)}`)
  }
  const { mode, count } = recipe.color
  const swatchCount = mode === 'photo-palette' ? count : mode === 'photo' ? style.swatches?.(params) : undefined
  const { columns, rows } = style.grid(params, crop.height / crop.width, limit)
  const detected = swatchCount === undefined ? [] : swatchesOf(colors, swatchCount)
  const context: CellContext = {
    params,
    columns,
    rows,
    seed: recipe.seed,
    painter: createPainter(recipe.color, detected, recipe.intensity),
    // By the shape of the crop, so that the characters are the same at every size.
    shapes: () => zoneCoverage(drawAtlas(characters, (crop.height * columns) / (crop.width * rows), face)),
    sample: (sampleColumns, sampleRows, smooth) => {
      const { width, height, data } = averaged(store, frame, sampleColumns, sampleRows, smooth)
      return { width, height, data: data.slice() }
    },
  }
  const { brightness, contrast, coverage } = recipe.intensity
  return leaveOut(cellsOf(style, context, frame, [face.id, recipe.color, brightness, contrast, detected]), coverage)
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

/** The subject in the whole photo, for `maskAt`. */
function maskTexture(gpu: Gpu, photo: Photo): WebGLTexture {
  const { width, height, fit } = textureSize(gpu, photo.image)
  const alpha = fit(cutout(photo)).data
  const mask = new Uint8Array(width * height)
  for (let i = 0; i < mask.length; i++) mask[i] = alpha[i * 4 + 3]!
  return gpu.texture('R8', width, height, mask, { filter: gpu.gl.LINEAR, mipmaps: true })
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
}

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
 * Puts the tiles into a premultiplied texture, which leaves the pixels on the GPU: reading them
 * back would wait for everything drawn before.
 */
function copyInto(gpu: Gpu, into: Target, width: number, height: number, seed: number): Take {
  return (image, tile, from, [x, y]) => {
    gpu.gl.scissor(x, y, tile.width, tile.height)
    gpu.draw(premultiplyShader, into, [width, height], { u_input: image.texture }, { u_from: [from[0] - x, from[1] - y] }, { seed, grid: [1, 1] })
  }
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
  /** Names a drawing made over and over, whose errors are asked for once. */
  shape?: string,
): void {
  const { gpu, recipe, style, cells, crop, frame, photo } = scene
  const { gl } = gpu
  const unit = Math.max(width, height)
  const posts = recipe.post.slice(0, postCount).map((step) => ({
    step,
    effect: registry.post.find((each) => each.id === step.id)!,
  }))

  // The copy is a rendering of its own, so it does not depend on the tiles.
  const reduced = posts.map(({ effect }, index) => {
    if (!effect.passes.some((pass) => pass.reduced)) return undefined
    const small = fitSize({ width, height }, Math.min(reducedSize, unit))
    const copy = gpu.target(small.width, small.height, gl.LINEAR)
    const whole = { x: 0, y: 0, ...small }
    const take = copyInto(gpu, copy, small.width, small.height, recipe.seed)
    drawImage(registry, scene, small.width, small.height, index, reducedSize, whole, take, shape && `${shape} reduced ${index}`)
    return copy
  })

  // Reaches add up along the whole chain: what a pass reads, the passes before it must have
  // drawn. These are in drawing order, the style's and then the post effects'.
  const reaches = [{ passes: style.passes, params: recipe.style.params }]
    .concat(posts.map(({ step, effect }) => ({ passes: effect.passes, params: step.params })))
    .flatMap(({ passes, params }) => passes.map((pass) => pass.reach?.(params) ?? 0))
  /** Pixels around a tile that the passes after the first `count` still read. */
  const beyond = (count: number) => margin(reaches.slice(count), unit)
  const around = beyond(0)
  // Smaller tiles where a tile and what is around it would not fit a texture.
  const tooLarge = (size: number) => Math.min(tileSize + 2 * around, size) > gpu.maxTexture
  const side = tooLarge(width) || tooLarge(height) ? gpu.maxTexture - 2 * around : tileSize
  if (side < 1) {
    throw new Error('The effects read too far for this size. A long reach needs a reduced pass.')
  }
  const fboWidth = Math.min(side + 2 * around, width)
  const fboHeight = Math.min(side + 2 * around, height)
  const targets = [gpu.target(fboWidth, fboHeight), gpu.target(fboWidth, fboHeight), gpu.target(fboWidth, fboHeight)]

  gl.enable(gl.SCISSOR_TEST)
  for (const planned of planTiles(region.width, region.height, side)) {
    const tile = { ...planned, x: planned.x + region.x, y: planned.y + region.y }
    const origin = [Math.max(0, tile.x - around), Math.max(0, tile.y - around)] as const
    const place = {
      ...placement(origin, width, height, crop, photo),
      u_backdrop: backdrops.indexOf(recipe.backdrop),
      u_coverage: recipe.intensity.coverage,
    }
    let passed = 0
    const run = (shader: string, textures: { input?: Target; source?: Target; reduced?: WebGLTexture }, uniforms: Uniforms) => {
      const { input, source } = textures
      const into = targets.find((each) => each !== input && each !== source)!
      // Only the tile and what the later passes read of it is drawn, within the image.
      const more = beyond(passed)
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
          ...(input && { u_input: input.texture }),
          ...(source && { u_source: source.texture }),
          ...(textures.reduced && { u_reduced: textures.reduced }),
        },
        { ...place, ...uniforms },
        { seed: recipe.seed, grid: [cells.columns, cells.rows] },
      )
      return into
    }
    const chain = (passes: readonly Pass[], schema: readonly Param[], params: Params, source?: Target, small?: Target) =>
      passes.reduce<Target | undefined>(
        (input, pass) => {
          passed++
          return run(
            pass.shader,
            { input, source, reduced: small?.texture },
            { ...paramUniforms(schema, params), ...pass.uniforms?.({ params, frame }) },
          )
        },
        source,
      )

    const layer = chain(style.passes, style.params, recipe.style.params)
    const { blend, backdropOpacity, styleOpacity } = recipe
    const mixed = blend !== 'normal' || backdropOpacity !== 1 || styleOpacity !== 1
    let image = run(
      mixed ? mixShader : composeShader,
      { input: layer },
      {
        u_background: rgb(recipe.color.background).map((channel) => channel / 255),
        ...(mixed && { u_blend: blends.indexOf(blend), u_backdropOpacity: backdropOpacity, u_styleOpacity: styleOpacity }),
      },
    )
    posts.forEach(({ step, effect }, index) => {
      const result = chain(effect.passes, effect.params, step.params, image, reduced[index])!
      image =
        step.scope === 'all'
          ? result
          : run(scopeShader, { input: result, source: image }, { u_scope: scopes.indexOf(step.scope) })
    })
    // Only the finished image is clipped: the effects in between read it whole. After an effect
    // that draws around the subject, the mask is no longer where the image ends.
    const spills = posts.some(({ step, effect }) => step.scope !== 'subject' && effect.spills?.(step.params))
    if (recipe.backdrop === 'transparent' && posts.length && !spills && postCount === recipe.post.length) {
      image = run(clipShader, { input: image }, {})
    }

    take(image, tile, [tile.x - origin[0], tile.y - origin[1]], [planned.x, planned.y])
  }
  // Once all tiles are drawn: an error stays recorded until it is asked for, and a shape that was
  // asked about after its first tile would be trusted for the others.
  gpu.check(`a picture of ${width}×${height}px`, shape)

  gl.disable(gl.SCISSOR_TEST)
  gpu.release([...targets, ...reduced.filter((each) => each !== undefined)], [])
}

/** The frame as adjusted, and with face detail, and what they were made from. */
interface Developed {
  ready: Prepared
  settings: string
  adjusted: Bitmap
  faces: readonly Face[] | undefined
  faceDetail: number
  frame: Bitmap
}

interface Drawing {
  gpu: Gpu
  recipe: Recipe
  style: StyleEffect
  cells: CellGrid
  frame: Bitmap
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

export function createRenderer(registry: Registry) {
  const store = createStore(keptBytes)
  const kept: Kept = { store, cellsOf: createCellCache(store) }
  let gpu: Gpu | undefined
  let prepared: Prepared | undefined
  let uploaded: Upload | undefined
  let developed: Developed | undefined
  /** When the last picture for the screen began to be drawn. */
  let began = 0

  function context(): Gpu {
    if (!gpu || gpu.gl.isContextLost()) gpu = createGpu()
    return gpu
  }

  // Preparing the frame is the slow part, and most changes keep the photo and crop.
  function reuse(photo: Photo): Prepared {
    const last = prepared?.photo
    const same =
      last &&
      last.image === photo.image &&
      last.mask === photo.mask &&
      JSON.stringify(last.crop) === JSON.stringify(photo.crop)
    prepared = same ? prepared! : prepare({ ...photo, crop: photo.crop && { ...photo.crop } })
    return prepared
  }

  function upload(current: Gpu, photo: Photo): Upload {
    if (uploaded?.gpu !== current || uploaded.photo.image !== photo.image || uploaded.photo.mask !== photo.mask) {
      if (uploaded?.gpu === current) current.release([], [uploaded.mask, uploaded.original])
      uploaded = { gpu: current, photo, mask: maskTexture(current, photo) }
    }
    return uploaded
  }

  // Reading the adjusted frame back and bringing out the faces is slow, and a change of style,
  // color or effect needs neither.
  function develop(current: Gpu, ready: Prepared, recipe: Recipe, faces: Photo['faces'], mask: WebGLTexture, quick: boolean): Developed {
    const { faceDetail } = recipe
    const settings = JSON.stringify([recipe.adjust, recipe.seed])
    const last = developed?.ready === ready && developed.settings === settings ? developed : undefined
    if (last && last.faces === faces && last.faceDetail === faceDetail) return last
    const adjusted = last?.adjusted ?? adjust(current, registry, recipe, ready, mask, quick)
    const frame = enhanceFaces(adjusted, faces ?? [], ready.crop, faceDetail)
    // What was kept for the frame this one replaces would only take up room.
    if (developed && developed.frame !== frame) store.release(developed.frame)
    developed = { ready, settings, adjusted, faces, faceDetail, frame }
    return developed
  }

  /** Runs `work`, and again on a new context when the graphics context is lost during it. */
  async function draw<T>(photo: Photo, input: Recipe, work: (drawing: Drawing) => T, quick = false): Promise<T> {
    const recipe = parseRecipe(input, registry)
    const style = registry.styles.find((each) => each.id === recipe.style.id)!
    const face = fontById(recipe.font)
    const font = await loadFont(face)
    const ready = reuse(photo)
    for (let attempt = 1; ; attempt++) {
      const current = context()
      try {
        const held = upload(current, ready.photo)
        const { adjusted, frame } = develop(current, ready, recipe, photo.faces, held.mask, quick)
        const cells = styleCells(style, recipe, ready.crop, frame, adjusted, font, face, current.maxTexture, kept)
        return work({ gpu: current, recipe, style, cells, frame, ready, upload: held })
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
    { size, tileSize = 1024, region }: RenderOptions,
    quick: boolean,
    output: (scene: Scene, region: Rect, run: (take: Take) => void) => T,
  ): Promise<T> {
    const largest = region ? 8 * maxSize : maxSize
    if (!Number.isInteger(size) || size < 1 || size > largest) {
      throw new Error(`The size must be a whole number from 1 to ${largest}.`)
    }
    if (!Number.isInteger(tileSize) || tileSize < 1) {
      throw new Error('The tile size must be a positive whole number.')
    }
    return draw(
      photo,
      input,
      ({ gpu, recipe, style, cells, frame, ready, upload }) => {
        const { width, height } = fitSize(ready.crop, size)
        if (region) checkRegion(region, width, height)
        const own: Textures = cellTextures(gpu, cells, height / width, fontById(recipe.font))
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
        const textures: Textures = { u_mask: upload.mask, ...own }
        if (recipe.backdrop === 'original') {
          textures.u_photo = upload.original ??= photoTexture(gpu, ready.photo.image)
        }
        const scene: Scene = {
          gpu,
          recipe,
          style,
          cells,
          frame,
          crop: ready.crop,
          photo: ready.photo.image,
          textures,
        }
        const shape = quick
          ? [style.id, width, height, region?.width, region?.height, recipe.backdrop, ...recipe.post.map((step) => step.id)].join(' ')
          : undefined
        const part = region ?? { x: 0, y: 0, width, height }
        const result = output(scene, part, (take) =>
          drawImage(registry, scene, width, height, recipe.post.length, tileSize, part, take, shape),
        )
        gpu.release([], Object.values(own))
        return result
      },
      quick,
    )
  }

  return {
    /** The current context, replaced after a loss. */
    get context(): WebGL2RenderingContext {
      return context().gl
    },

    /** The recipe with every setting filled in, as a rendering reads it. */
    parse: (input: Recipe): Recipe => parseRecipe(input, registry),

    /** The cell grid alone, for text output. */
    cells(photo: Photo, recipe: Recipe): Promise<CellGrid> {
      return draw(photo, recipe, ({ cells }) => cells)
    },

    async render(photo: Photo, input: Recipe, options: RenderOptions): Promise<Rendering> {
      return paint(photo, input, options, false, (scene, region, run) => {
        const image = new ImageData(region.width, region.height)
        run(readInto(scene.gpu, image))
        return { image, cells: scene.cells }
      })
    },

    /**
     * The same picture for the screen, which is never read back: it stays on the GPU, and errors
     * are asked for only when something of a new shape is drawn.
     */
    async renderBitmap(photo: Photo, input: Recipe, options: RenderOptions): Promise<ImageBitmap> {
      return paint(photo, input, options, true, ({ gpu, recipe }, region, run) => {
        began = performance.now()
        run(showOn(gpu, region, recipe.seed))
        return (gpu.gl.canvas as OffscreenCanvas).transferToImageBitmap()
      })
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

    dispose(): void {
      gpu?.gl.getExtension('WEBGL_lose_context')?.loseContext()
      gpu = undefined
      prepared = undefined
      uploaded = undefined
      developed = undefined
      store.clear()
    },
  }
}

export type Renderer = ReturnType<typeof createRenderer>
