/**
 * Draws the steps of a plan: each as the renderer draws a recipe alone, a photo or picture as it
 * is, two pictures laid over one another through a mask, or effects and texts over one. What was
 * drawn for the screen is kept by node, so that a change to one node draws that node and what
 * takes it, and no other.
 */
import { fitSize } from './geometry'
import type { Bitmap, Rect } from './bitmap'
import type { Registry } from './effect'
import type { Gpu, Target } from './gpu'
import type { Matte } from './matte'
import { movesIn, type MergeMask } from './merge'
import { checkCost, inputsOf, readSize, stepsOf, type Developing, type Over, type Plan, type Step, type StepMask } from './plan'
import { blends, parseRecipe, type Recipe } from './recipe'
import type { Photo } from './renderer'
import { mergeShader } from './shaders'
import { margin, planTiles } from './tiles'
import { turnedPhoto } from './turn'
import { resample, resampleValues } from './sample'

/** A drawing of `area` of the picture: on the graphics processor, or read back where too large. */
export type Drawn = { area: Rect } & ({ target: Target } | { image: ImageData })

export interface SideOptions {
  size: number
  tileSize: number
  region?: Rect | undefined
  preview?: boolean | undefined
  phase?: number | undefined
  /** Names the work the renderer keeps for this side. */
  owner?: string | undefined
}

/** The photo itself or one of the pictures passed with it, and where it lies in the output. */
export interface Placed {
  image: Bitmap
  /** The photo, whose texture the renderer keeps. */
  photo?: Photo
  at: readonly [number, number]
  drawn: readonly [number, number]
}

/**
 * What the renderer does for a plan. `S` holds what it keeps of one photo: a drawn picture that a
 * style or an adjustment reads is a photo of its own, with a source of its own.
 */
export interface MergeHost<S> {
  registry: Registry
  context(): Gpu
  /** A recipe drawn as it is alone. */
  paint(photo: Photo, recipe: Recipe, options: SideOptions, source?: S): Promise<Drawn>
  /** The effects and texts of `recipe` over pictures that `base` has at the sizes they are read at. */
  effects(photo: Photo, recipe: Recipe, options: SideOptions, base: (width: number, height: number) => Drawn): Promise<Drawn>
  matte(photo: Photo, recipe: Recipe, mask: MergeMask, options: SideOptions, source?: S): Promise<Matte>
  /** The whole photo with the adjustments of `recipe`, at most `readSize` pixels long. */
  developed(photo: Photo, recipe: Recipe, options: SideOptions, source?: S): Promise<Bitmap>
  place(placed: Placed, area: Rect): Drawn
  /** A source for a drawn picture, whose drawings have the proportions of `shape`. */
  source(shape: { width: number; height: number }): S
  /** Releases what a source holds. */
  drop(source: S): void
  /** Lets go of what was kept for an owner. */
  forget(owner: string): void
}

/** Which drawings to keep: under whose name, and of which nodes; all other nodes' are let go of. */
export interface Sides {
  owner: string
  nodes: readonly string[]
}

/** A drawn picture as a photo, which a style or an adjustment reads. */
interface Read<S> {
  photo: Photo
  source: S
}

interface Kept {
  node: string
  key: string
  value: unknown
  bytes: number
  drop(): void
}

/** A drawing that a step made. */
interface Made {
  drawn: Drawn
  /** The context it was drawn in, which alone can release it: it may be replaced during a rendering. */
  gpu: Gpu
  /** Not kept, so that whoever asked for it releases it. */
  temporary: boolean
}

/** One rendering of a plan. */
interface Rendering<S> {
  photo: Photo
  plan: Plan
  sides: Sides | undefined
  /** The longest edge asked of the rendering itself; effects and styles read copies of other sizes. */
  size: number
  /** How many steps take each step. */
  uses: Map<Step, number>
  /** What this rendering has drawn that it may ask for again. */
  steps: Map<Step, Map<string, Made>>
  reads: Map<Step, Read<S>>
  mattes: Map<string, Matte>
  /** Sources that nothing keeps, released when the rendering ends. */
  sources: S[]
}

/** Bytes of drawings kept for the next rendering. */
const budget = 384 * 1024 * 1024
/** Longest edge drawn without reading back, which a picture for the screen stays under. */
export const onCard = 2048
const tile = 1024

const ids = new WeakMap<object, number>()
let count = 0
const idOf = (value: object | undefined) => {
  if (!value) return 0
  if (!ids.has(value)) ids.set(value, ++count)
  return ids.get(value)!
}

const photoKey = ({ image, mask, faces, picture, foreground, crop, turn }: Photo) =>
  JSON.stringify([idOf(image), idOf(mask), idOf(faces), idOf(picture), idOf(foreground), crop, turn])

/** A short name of a text, two hashes of 32 bits of it. */
function digest(text: string): string {
  let [a, b] = [0xdeadbeef, 0x41c6ce57]
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    a = Math.imul(a ^ code, 2654435761)
    b = Math.imul(b ^ code, 1597334677)
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909)
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909)
  return `${(a >>> 0).toString(36)}.${(b >>> 0).toString(36)}`
}

const bytesOf = ({ area }: Drawn) => area.width * area.height * 4

/** A rectangle with `by` pixels more on every side, within the picture. */
function grown({ x, y, width, height }: Rect, by: number, whole: { width: number; height: number }): Rect {
  const [left, top] = [Math.max(0, x - by), Math.max(0, y - by)]
  return { x: left, y: top, width: Math.min(whole.width, x + width + by) - left, height: Math.min(whole.height, y + height + by) - top }
}

export function createMerger<S>(host: MergeHost<S>) {
  const { registry } = host
  /** By owner and slot, the latest used last. */
  const kept = new Map<string, Map<string, Kept>>()
  /** By owner, node, input and size, the mask last drawn there. */
  const mattes = new Map<string, { owner: string; node: string; key: string; matte: Matte }>()
  /** One rendering at a time, so that none releases what another still reads. */
  let queue: Promise<unknown> = Promise.resolve()
  /** What says that a step draws the same as before. */
  const digests = new WeakMap<Step, string>()
  const moves = new WeakMap<Step, boolean>()

  function release(drawn: Drawn, gpu: Gpu) {
    // What a lost context held went with it.
    if ('target' in drawn && gpu === host.context()) gpu.release([drawn.target], [])
  }

  function drop(owner: string, slot: string) {
    const slots = kept.get(owner)
    const entry = slots?.get(slot)
    if (!entry) return
    entry.drop()
    slots!.delete(slot)
  }

  /** Lets go of the drawings and masks of nodes that are no longer there. */
  function retain({ owner, nodes }: Sides) {
    for (const [slot, { node }] of kept.get(owner) ?? []) {
      if (nodes.includes(node)) continue
      drop(owner, slot)
      host.forget(`${owner} ${node}`)
    }
    for (const [slot, entry] of mattes) {
      if (entry.owner === owner && !nodes.includes(entry.node)) mattes.delete(slot)
    }
  }

  const held = () => [...kept.values()].flatMap((slots) => [...slots.values()]).reduce((sum, { bytes }) => sum + bytes, 0)

  function trim() {
    let over = held() - budget
    for (const [owner, slots] of kept) {
      for (const [slot, { bytes }] of slots) {
        if (over <= 0) return
        drop(owner, slot)
        over -= bytes
      }
    }
  }

  /** The kept value of a slot, if it still is what `key` says. */
  function found<T>(sides: Sides | undefined, slot: string, key: string): T | undefined {
    const slots = sides && kept.get(sides.owner)
    const entry = slots?.get(slot)
    if (!entry || entry.key !== key) return
    slots!.delete(slot)
    slots!.set(slot, entry)
    return entry.value as T
  }

  /** Whether the node's work is kept, and if so keeps `entry`. */
  function keep(sides: Sides | undefined, slot: string, entry: Kept): boolean {
    if (!sides || !sides.nodes.includes(entry.node)) return false
    drop(sides.owner, slot)
    let slots = kept.get(sides.owner)
    if (!slots) kept.set(sides.owner, (slots = new Map()))
    slots.set(slot, entry)
    return true
  }

  const done = ({ drawn, gpu, temporary }: Made) => {
    if (temporary) release(drawn, gpu)
  }

  /** The size of the whole picture, as the renderer takes it from the photo. */
  function wholeOf(photo: Photo, { size, preview }: SideOptions) {
    const { image, crop } = turnedPhoto(photo, preview ? size : undefined)
    return fitSize(crop ?? image, size)
  }

  const ownMoves = (step: Step): boolean => {
    if (step.kind === 'look') return movesIn(step.recipe, registry)
    if (step.kind !== 'finish') return false
    return step.post.some(({ id, params }) => registry.post.find((each) => each.id === id)!.params.some((param) => param.motion && Number(params[param.id]) > 0))
  }

  /** Whether anything of a step's picture changes with the phase. */
  function movesWith(step: Step): boolean {
    let found = moves.get(step)
    if (found === undefined) moves.set(step, (found = ownMoves(step) || inputsOf(step).some(movesWith)))
    return found
  }

  function digestOf(step: Step, photo: Photo): string {
    let found = digests.get(step)
    if (found === undefined) {
      // The steps under this one are told by their own digests, and the node's name by the slot.
      const settings = JSON.stringify(step, function (this: unknown, key, value: unknown) {
        if (this === step && (key === 'id' || key === 'sealed')) return undefined
        // A gradient's `from` is a color, which is part of the settings.
        return typeof value === 'object' && (key === 'from' || key === 'base' || key === 'step') ? undefined : value
      })
      const picture = step.kind === 'image' ? idOf(photo.pictures![step.picture]) : 0
      digests.set(step, (found = digest(JSON.stringify([settings, picture, inputsOf(step).map((input) => digestOf(input, photo))]))))
    }
    return found
  }

  const keyOf = (step: Step, { photo, plan }: Rendering<S>, { size, tileSize, preview, region, phase }: SideOptions) =>
    JSON.stringify([digestOf(step, photo), size, tileSize, preview, region, movesWith(step) ? phase : undefined, plan.seconds, photoKey(photo)])

  /** What the effects and texts over a picture, and its masks, are drawn as: a recipe of them alone. */
  function chainOf(
    { seconds }: Plan,
    developing: Developing | undefined,
    { post = [], texts = [], seed = 1 }: Partial<Pick<Recipe, 'post' | 'texts' | 'seed'>> = {},
  ): Recipe {
    const blank = parseRecipe({ version: 1, style: { id: registry.styles[0]!.id }, adjust: { auto: false } }, registry)
    return { ...blank, ...developing, post, texts, seed, backdrop: 'transparent', motion: { seconds, effects: [] } }
  }

  /** `over` laid on `under`, both of the same area. */
  function blend(under: Drawn, over: Drawn, node: Over, seed: number, matte: Matte | undefined, whole: { width: number; height: number }): Drawn {
    const gpu = host.context()
    const { gl } = gpu
    const { area } = under
    const coverage = matte && gpu.texture('R8', matte.width, matte.height, matte.data, { filter: gl.LINEAR, mipmaps: true })
    const draw = (into: Target, first: WebGLTexture, second: WebGLTexture, origin: readonly [number, number], size: readonly [number, number]) =>
      gpu.draw(
        mergeShader,
        into,
        size,
        { u_input: second, u_source: first, ...(coverage && { u_reduced: coverage }) },
        {
          u_origin: origin,
          u_size: [whole.width, whole.height],
          u_opacity: node.opacity,
          u_blend: blends.indexOf(node.blend),
          u_masked: Number(coverage !== undefined),
        },
        { seed, grid: [1, 1] },
      )
    let result: Drawn
    /** What the blend has made and not handed on, which goes also when it fails. */
    const scratch: { targets: Target[]; textures: (WebGLTexture | undefined)[] } = { targets: [], textures: [coverage] }
    try {
      if ('target' in under && 'target' in over) {
        const target = gpu.target(area.width, area.height)
        scratch.targets.push(target)
        draw(target, under.target.texture, over.target.texture, [area.x, area.y], [area.width, area.height])
        result = { area, target }
      } else {
        const image = new ImageData(area.width, area.height)
        const target = gpu.target(Math.min(tile, area.width), Math.min(tile, area.height))
        scratch.targets.push(target)
        for (const part of planTiles(area.width, area.height, tile)) {
          const [first, second] = [under, over].map((each) => {
            gl.pixelStorei(gl.UNPACK_ROW_LENGTH, area.width)
            gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, part.x)
            gl.pixelStorei(gl.UNPACK_SKIP_ROWS, part.y)
            const { data } = (each as { image: ImageData }).image
            const texture = gpu.texture('RGBA8', part.width, part.height, new Uint8Array(data.buffer))
            scratch.textures.push(texture)
            gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0)
            gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0)
            gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0)
            return texture
          })
          draw(target, first!, second!, [area.x + part.x, area.y + part.y], [part.width, part.height])
          gl.pixelStorei(gl.PACK_ROW_LENGTH, area.width)
          gl.pixelStorei(gl.PACK_SKIP_PIXELS, part.x)
          gl.pixelStorei(gl.PACK_SKIP_ROWS, part.y)
          gl.readPixels(0, 0, part.width, part.height, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(image.data.buffer))
          gl.pixelStorei(gl.PACK_ROW_LENGTH, 0)
          gl.pixelStorei(gl.PACK_SKIP_PIXELS, 0)
          gl.pixelStorei(gl.PACK_SKIP_ROWS, 0)
          gpu.release([], scratch.textures.splice(1))
        }
        result = { area, image }
      }
      gpu.check(`a merge of ${whole.width}×${whole.height}px`)
      // A drawing on the card is the result itself, and stays.
      if ('target' in result) scratch.targets.pop()
      return result
    } finally {
      gpu.release(scratch.targets, scratch.textures)
    }
  }

  /**
   * A step drawn once in a rendering for each size and area asked for. What more than one step
   * takes in, and the copies that effects and styles read, stay until the rendering ends.
   */
  async function node(step: Step, options: SideOptions, rendering: Rendering<S>): Promise<Made> {
    const { photo, sides } = rendering
    const whole = wholeOf(photo, options)
    const { region } = options
    const place = `${whole.width}×${whole.height}${region ? ` ${region.x},${region.y},${region.width},${region.height}` : ''}`
    let drawings = rendering.steps.get(step)
    const before = drawings?.get(place)
    if (before) return { ...before, temporary: false }

    const slot = `${step.id} ${step.kind} ${place}`
    const key = keyOf(step, rendering, options)
    let made = found<Made>(sides, slot, key)
    if (made && made.gpu !== host.context()) made = undefined
    if (!made) {
      const drawn = await nodeAt(step, options, whole, rendering)
      const gpu = host.context()
      made = { drawn, gpu, temporary: false }
      const entry = { node: step.id, key, value: made, bytes: bytesOf(drawn), drop: () => release(drawn, gpu) }
      if (!keep(sides, slot, entry)) made = { drawn, gpu, temporary: true }
    }
    if ((rendering.uses.get(step) ?? 0) < 2 && options.size === rendering.size) return made
    // What the merger keeps is its own to release, after the rendering.
    if (!drawings) rendering.steps.set(step, (drawings = new Map()))
    drawings.set(place, made)
    return { ...made, temporary: false }
  }

  /** The picture of a step, drawn at the size it is read at, as a photo. */
  async function read(step: Step, options: SideOptions, rendering: Rendering<S>): Promise<Read<S>> {
    const before = rendering.reads.get(step)
    if (before) return before
    const at = { size: readSize, tileSize: options.tileSize, preview: options.preview, phase: options.phase }
    const { sides, photo } = rendering
    const slot = `${step.id} ${step.kind} read`
    const key = keyOf(step, rendering, at)
    let value = found<Read<S>>(sides, slot, key)
    if (!value) {
      const made = await node(step, at, rendering)
      let pixels: ImageData
      try {
        pixels = pixelsOf(made.drawn)
      } finally {
        done(made)
      }
      const longest = options.preview ? readSize : undefined
      const { image, crop } = turnedPhoto(photo, longest)
      const source = host.source(crop ?? image)
      value = { photo: asPhoto(photo, pixels, longest), source }
      const bytes = 3 * pixels.data.byteLength
      if (!keep(sides, slot, { node: step.id, key, value, bytes, drop: () => host.drop(source) })) rendering.sources.push(source)
    }
    rendering.reads.set(step, value)
    return value
  }

  /**
   * A drawn picture as a photo that lies where the given one does: the person in it is where the
   * photo's mask has them, and what is transparent of it stays so.
   */
  function asPhoto(given: Photo, pixels: ImageData, longest: number | undefined): Photo {
    const { image, mask, crop, picture } = turnedPhoto(given, longest)
    const drawn: Photo = { image: pixels, ...(picture && { picture }) }
    if (!mask) return drawn
    const { width, height } = pixels
    const person = resampleValues(mask, width, height, crop ?? { x: 0, y: 0, width: image.width, height: image.height })
    const data = new Uint8ClampedArray(pixels.data)
    for (let i = 0; i < person.length; i++) data[i * 4 + 3] = Math.min(data[i * 4 + 3]!, person[i]!)
    return { ...drawn, mask: { width, height, data: person }, foreground: { width, height, data } }
  }

  /** The photo or a picture of its own, as it lies in the output. */
  function placed(step: Step & { kind: 'photo' | 'image' }, options: SideOptions, whole: { width: number; height: number }, given: Photo): Drawn {
    const area = options.region ?? { x: 0, y: 0, ...whole }
    const photo = turnedPhoto(given, options.preview ? options.size : undefined)
    if (step.kind === 'photo') {
      const { image, crop = { x: 0, y: 0, width: image.width, height: image.height } } = photo
      const [across, down] = [whole.width / crop.width, whole.height / crop.height]
      return host.place({ image, photo, at: [-crop.x * across, -crop.y * down], drawn: [image.width * across, image.height * down] }, area)
    }
    const image = given.pictures![step.picture]!
    const fit = step.fit === 'cover' ? Math.max : Math.min
    const scale = fit(whole.width / image.width, whole.height / image.height) * step.size
    const [width, height] = [image.width * scale, image.height * scale]
    return host.place({ image, at: [step.x * whole.width - width / 2, step.y * whole.height - height / 2], drawn: [width, height] }, area)
  }

  async function nodeAt(step: Step, options: SideOptions, whole: { width: number; height: number }, rendering: Rendering<S>): Promise<Drawn> {
    const { photo, sides, plan } = rendering
    switch (step.kind) {
      case 'photo':
      case 'image':
        return placed(step, options, whole, photo)
      case 'adjust': {
        const input = step.from && (await read(step.from, options, rendering))
        const developing = { adjust: step.adjust, faceDetail: step.faceDetail }
        const adjusted = await host.developed(input?.photo ?? photo, chainOf(plan, developing), options, input?.source)
        return host.place({ image: adjusted, at: [0, 0], drawn: [whole.width, whole.height] }, options.region ?? { x: 0, y: 0, ...whole })
      }
      case 'look': {
        const phase = options.phase !== undefined && movesIn(step.recipe, registry) ? options.phase : undefined
        const own = { ...options, phase, owner: sides && `${sides.owner} ${step.id}` }
        if (!step.from) return host.paint(photo, step.recipe, own)
        const input = await read(step.from, options, rendering)
        return host.paint(input.photo, step.recipe, own, input.source)
      }
      case 'blend':
        return blended(step, options, whole, rendering)
      case 'finish':
        return finished(step, options, whole, rendering)
    }
  }

  async function matteFor(
    { settings, from, adjust, faceDetail }: StepMask,
    options: SideOptions,
    rendering: Rendering<S>,
    at?: { owner: string; node: string; input: number },
  ): Promise<Matte> {
    const { photo, plan } = rendering
    const longest = options.preview ? options.size : undefined
    const drawn = from && [digestOf(from, photo), movesWith(from) ? options.phase : undefined]
    const key = JSON.stringify([settings, adjust, faceDetail, drawn, longest, photoKey(photo)])
    const slot = at && `${at.owner} ${at.node} ${at.input} ${longest}`
    let matte = rendering.mattes.get(key) ?? [...mattes.values()].find((each) => each.key === key)?.matte
    if (!matte) {
      const input = from && (await read(from, options, rendering))
      const recipe: Recipe = { ...chainOf(plan, { adjust, faceDetail }), backdrop: 'palette' }
      matte = await host.matte(input?.photo ?? photo, recipe, settings, options, input?.source)
    }
    rendering.mattes.set(key, matte)
    if (at && slot) {
      mattes.delete(slot)
      mattes.set(slot, { owner: at.owner, node: at.node, key, matte })
      if (mattes.size > 8) mattes.delete(mattes.keys().next().value!)
    }
    return matte
  }

  /** The inputs of a merge laid over one another, two at a time. */
  async function blended(step: Step & { kind: 'blend' }, options: SideOptions, whole: { width: number; height: number }, rendering: Rendering<S>): Promise<Drawn> {
    const at = rendering.sides?.nodes.includes(step.id) ? { owner: rendering.sides.owner, node: step.id } : undefined
    if (at && !step.over.some(({ mask }) => mask)) {
      for (const [key, entry] of mattes) if (entry.owner === at.owner && entry.node === at.node) mattes.delete(key)
    }
    const found: (Matte | undefined)[] = []
    for (const [input, { mask }] of step.over.entries()) found.push(mask && (await matteFor(mask, options, rendering, at && { ...at, input })))

    let under = await node(step.base, options, rendering)
    // The inputs are let go of also when another one or a blend fails, as after a lost context.
    try {
      for (const [i, over] of step.over.entries()) {
        const second = await node(over.step, options, rendering)
        try {
          const drawn = blend(under.drawn, second.drawn, over, step.seed, found[i], whole)
          done(under)
          under = { drawn, gpu: host.context(), temporary: true }
        } finally {
          done(second)
        }
      }
    } catch (error) {
      done(under)
      throw error
    }
    return under.drawn
  }

  /** Effects and texts over the picture of another step. */
  async function finished(step: Step & { kind: 'finish' }, options: SideOptions, whole: { width: number; height: number }, rendering: Rendering<S>): Promise<Drawn> {
    const unit = Math.max(whole.width, whole.height)
    const effects = step.post.map((added) => ({ added, effect: registry.post.find((effect) => effect.id === added.id)! }))
    const reaches = effects.flatMap(({ added, effect }) => effect.passes.map((pass) => pass.reach?.(added.params) ?? 0))
    const { region } = options
    const area = grown(region ?? { x: 0, y: 0, ...whole }, margin(reaches, unit), whole)

    // Effects that read a reduced copy of the whole picture have it drawn at that size.
    const gpu = host.context()
    const sizes = new Set(
      effects.flatMap(({ effect }) => {
        const own = effect.passes.flatMap(({ reduced }) => (reduced ? [reduced === true ? 512 : reduced] : []))
        return own.length ? [Math.min(Math.max(...own), unit, gpu.maxTexture)] : []
      }),
    )
    const base = await node(step.from, { ...options, region: region && area }, rendering)
    const reduced: { made: Made; width: number; height: number }[] = []
    const resized: Drawn[] = []
    try {
      for (const size of sizes) {
        const small = fitSize(whole, size)
        reduced.push({ made: await node(step.from, { ...options, size, region: undefined }, rendering), ...small })
      }
      const recipe = chainOf(rendering.plan, undefined, step)
      return await host.effects(rendering.photo, recipe, options, (width, height) => {
        if (width === whole.width && height === whole.height) return base.drawn
        const near = reduced.find((small) => Math.abs(small.width - width) < 2 && Math.abs(small.height - height) < 2) ?? reduced[0]
        const source = near?.made.drawn ?? base.drawn
        if (source.area.width === width && source.area.height === height) return source
        const sized = fitted(source, width, height)
        resized.push(sized)
        return sized
      })
    } finally {
      for (const each of resized) release(each, host.context())
      done(base)
      for (const { made } of reduced) done(made)
    }
  }

  /** A drawing of the whole picture at another size, which rounding or a limit of the card asks for. */
  function fitted(drawn: Drawn, width: number, height: number): Drawn {
    const image = resample(pixelsOf(drawn), width, height)
    return { area: { x: 0, y: 0, width, height }, image: new ImageData(new Uint8ClampedArray(image.data), width, height) }
  }

  function pixelsOf(drawn: Drawn): ImageData {
    if ('image' in drawn) return drawn.image
    const gpu = host.context()
    const { gl } = gpu
    const { width, height } = drawn.area
    const image = new ImageData(width, height)
    gl.bindFramebuffer(gl.FRAMEBUFFER, drawn.target.framebuffer)
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(image.data.buffer))
    gpu.check(`a picture of ${width}×${height}px`)
    return image
  }

  /** Runs `work` alone, and once more when the graphics context is lost during it. */
  function alone<T>(work: () => Promise<T>): Promise<T> {
    const run = async () => {
      for (let attempt = 1; ; attempt++) {
        const gpu = host.context()
        try {
          return await work()
        } catch (error) {
          const lost = gpu.gl.isContextLost()
          // What was kept of a lost context cannot be drawn with.
          if (lost) clear()
          if (!lost || attempt > 1) throw error
        }
      }
    }
    const next = queue.then(run)
    queue = next.catch(() => {})
    return next
  }

  function newRendering(photo: Photo, plan: Plan, size: number, sides: Sides | undefined): Rendering<S> {
    const uses = new Map<Step, number>()
    for (const step of stepsOf(plan.out)) for (const input of inputsOf(step)) uses.set(input, (uses.get(input) ?? 0) + 1)
    return { photo, plan, sides, size, uses, steps: new Map(), reads: new Map(), mattes: new Map(), sources: [] }
  }

  function end({ steps, sources }: Rendering<S>) {
    for (const drawings of steps.values()) for (const made of drawings.values()) done(made)
    for (const source of sources) host.drop(source)
    trim()
  }

  function clear() {
    for (const [owner, slots] of kept) for (const slot of slots.keys()) drop(owner, slot)
    kept.clear()
    mattes.clear()
  }

  /**
   * Draws the plan's picture and hands it to `take` before what was drawn for it is let go of.
   * With a region, `area` of the drawing may be larger.
   */
  function draw<T>(photo: Photo, plan: Plan, options: SideOptions, sides: Sides | undefined, take: (drawn: Drawn) => T): Promise<T> {
    return alone(async () => {
      const rendering = newRendering(photo, plan, options.size, sides)
      try {
        const made = await node(plan.out, options, rendering)
        try {
          return take(made.drawn)
        } finally {
          done(made)
        }
      } finally {
        end(rendering)
      }
    })
  }

  return {
    draw,
    read: pixelsOf,
    /** Refuses a plan that takes too much memory at a size. */
    check: (photo: Photo, { out }: Plan, options: SideOptions) => checkCost(out, wholeOf(photo, options)),
    matte: (photo: Photo, plan: Plan, mask: StepMask) =>
      alone(async () => {
        const rendering = newRendering(photo, plan, 0, undefined)
        try {
          return await matteFor(mask, { size: 0, tileSize: tile }, rendering)
        } finally {
          end(rendering)
        }
      }),
    retain,
    /** The bytes of the drawings and masks kept. */
    get bytes(): number {
      return held() + [...new Set([...mattes.values()].map(({ matte }) => matte))].reduce((sum, { data }) => sum + data.byteLength, 0)
    },
    clear,
  }
}
