/**
 * Draws the steps of a plan: each as the renderer draws a recipe alone, a photo or picture as it
 * is, two pictures laid over one another through a mask, or effects and texts over one. What was
 * drawn for the screen is kept by node, so that a change to one node draws that node and what
 * takes it, and no other.
 */
import { fitSize } from './geometry'
import type { Bitmap, Rect } from './bitmap'
import { allParams, type Registry } from './effect'
import type { Gpu, Target } from './gpu'
import type { Matte } from './matte'
import { movesIn, type MergeMask } from './merge'
import { holdsImage, inputsOf, memoryBudget, readSize, stepsOf, type Developing, type Over, type Plan, type Step, type StepMask } from './plan'
import { blends, parseRecipe, RecipeError, type Recipe } from './recipe'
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
}

type Size = { width: number; height: number }

/** One drawing of a step, at one size and area, and how many are still to take it. */
interface Job {
  options: SideOptions
  whole: Size
  readers: number
  made?: Made | undefined
  /** Set where the drawing is kept, which the merger releases and not the rendering. */
  entry?: Kept | undefined
}

/** A step's picture as a photo, and how many are still to read it. */
interface Reading<S> {
  at: SideOptions
  readers: number
  value?: Read<S>
  entry?: Kept | undefined
}

/**
 * One rendering of a plan. Which drawings it needs is found first; then each step is drawn once
 * for every size and area asked of it, and a drawing is let go of as soon as its last reader has
 * had it.
 */
interface Rendering<S> {
  photo: Photo
  plan: Plan
  sides: Sides | undefined
  /** Draws nothing, and only counts what drawing would hold. */
  dry: boolean
  jobs: Map<Step, Map<string, Job>>
  reads: Map<Step, Reading<S>>
  mattes: Map<string, Matte>
  /** The masks that a picture is to be read for, and the step that each is read of. */
  wanted: Map<string, Step>
  produced: Set<Step>
  digests: Map<Step, string>
  /** Drawings in the middle of being laid over one another, which nothing else holds. */
  scratch: Set<Made>
  /** Bytes held that are not kept, and the most of them at once. */
  loose: number
  peak: number
}

/** A drawn picture that is read: its pixels, the person in them, and the frame made of them. */
const readLayers = 3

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
  /**
   * What the rendering under way still takes, which nothing may let go of, and how many of its
   * drawings and reads do: steps with the same name and content share one kept entry.
   */
  const pinned = new Map<Kept, number>()
  const pin = (entry: Kept) => pinned.set(entry, (pinned.get(entry) ?? 0) + 1)
  const unpin = (entry: Kept) => {
    const holders = pinned.get(entry)! - 1
    if (holders) pinned.set(entry, holders)
    else pinned.delete(entry)
  }
  /** One rendering at a time, so that none releases what another still reads. */
  let queue: Promise<unknown> = Promise.resolve()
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
    for (const [slot, entry] of kept.get(owner) ?? []) {
      const { node } = entry
      if (nodes.includes(node) || pinned.has(entry)) continue
      drop(owner, slot)
      host.forget(`${owner} ${node}`)
    }
    for (const [slot, entry] of mattes) {
      if (entry.owner === owner && !nodes.includes(entry.node)) mattes.delete(slot)
    }
  }

  const held = () => [...kept.values()].flatMap((slots) => [...slots.values()]).reduce((sum, { bytes }) => sum + bytes, 0)

  /** Lets go of the drawings used longest ago, until they and the `loose` bytes fit the budget. */
  function trim(loose: number) {
    let over = held() + loose - budget
    for (const [owner, slots] of kept) {
      for (const [slot, entry] of slots) {
        if (over <= 0) return
        if (pinned.has(entry)) continue
        drop(owner, slot)
        over -= entry.bytes
      }
    }
  }

  /** The kept entry of a slot, if it still is what `key` says. */
  function found(sides: Sides | undefined, slot: string, key: string): Kept | undefined {
    const slots = sides && kept.get(sides.owner)
    const entry = slots?.get(slot)
    if (!entry || entry.key !== key) return
    slots!.delete(slot)
    slots!.set(slot, entry)
    return entry
  }

  /** Whether the node's work is kept, and if so keeps `entry`, taken by the rendering under way. */
  function keep(sides: Sides | undefined, slot: string, entry: Kept, loose: number): boolean {
    if (!sides || !sides.nodes.includes(entry.node)) return false
    let slots = kept.get(sides.owner)
    const last = slots?.get(slot)
    if (last && pinned.has(last)) return false
    drop(sides.owner, slot)
    if (!slots) kept.set(sides.owner, (slots = new Map()))
    slots.set(slot, entry)
    pin(entry)
    trim(loose)
    return true
  }

  /** The size of the whole picture, as the renderer takes it from the photo. */
  function wholeOf(photo: Photo, { size, preview }: SideOptions) {
    const { image, crop } = turnedPhoto(photo, preview ? size : undefined)
    return fitSize(crop ?? image, size)
  }

  const ownMoves = (step: Step): boolean => {
    if (step.kind === 'look') return movesIn(step.recipe, registry)
    if (step.kind !== 'finish') return false
    return step.post.some(({ id, params }) => {
      const schema = registry.post.find((each) => each.id === id)!.params
      const all = allParams(schema, params)
      return schema.some((param) => param.motion && Number(all[param.id]) > 0)
    })
  }

  /** Whether anything of a step's picture changes with the phase. */
  function movesWith(step: Step): boolean {
    let found = moves.get(step)
    if (found === undefined) moves.set(step, (found = ownMoves(step) || inputsOf(step).some(movesWith)))
    return found
  }

  function digestOf(step: Step, rendering: Rendering<S>): string {
    let found = rendering.digests.get(step)
    if (found === undefined) {
      // The steps under this one are told by their own digests, and the node's name by the slot.
      const settings = JSON.stringify(step, function (this: unknown, key, value: unknown) {
        if (this === step && (key === 'id' || key === 'sealed')) return undefined
        // A gradient's `from` is a color, which is part of the settings.
        return typeof value === 'object' && (key === 'from' || key === 'base' || key === 'step') ? undefined : value
      })
      const picture = step.kind === 'image' ? idOf(rendering.photo.pictures![step.picture]) : 0
      const inputs = inputsOf(step).map((input) => digestOf(input, rendering))
      rendering.digests.set(step, (found = digest(JSON.stringify([settings, picture, inputs]))))
    }
    return found
  }

  const keyOf = (step: Step, rendering: Rendering<S>, { size, tileSize, preview, region, phase }: SideOptions) =>
    JSON.stringify([digestOf(step, rendering), size, tileSize, preview, region, movesWith(step) ? phase : undefined, rendering.plan.seconds, photoKey(rendering.photo)])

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

  const placeOf = (whole: Size, region: Rect | undefined) =>
    `${whole.width}×${whole.height}${region ? ` ${region.x},${region.y},${region.width},${region.height}` : ''}`

  const jobAt = (rendering: Rendering<S>, step: Step, options: SideOptions): Job =>
    rendering.jobs.get(step)!.get(placeOf(wholeOf(rendering.photo, options), options.region))!

  const readingAt = ({ tileSize, preview, phase }: SideOptions): SideOptions => ({ size: readSize, tileSize, preview, phase })

  /** How far the effects of a step reach around a part, and the sizes of the copies they read. */
  function effectsOf(step: Step & { kind: 'finish' }, { region }: SideOptions, whole: Size) {
    const unit = Math.max(whole.width, whole.height)
    const effects = step.post.map((added) => {
      const effect = registry.post.find((effect) => effect.id === added.id)!
      return { added: { ...added, params: allParams(effect.params, added.params) }, effect }
    })
    const reaches = effects.flatMap(({ added, effect }) => effect.passes.map((pass) => pass.reach?.(added.params) ?? 0))
    const area = grown(region ?? { x: 0, y: 0, ...whole }, margin(reaches, unit), whole)
    const gpu = host.context()
    const sizes = new Set(
      effects.flatMap(({ effect }) => {
        const own = effect.passes.flatMap(({ reduced }) => (reduced ? [reduced === true ? 512 : reduced] : []))
        return own.length ? [Math.min(Math.max(...own), unit, gpu.maxTexture)] : []
      }),
    )
    return { area, sizes }
  }

  /** The drawings that effects over a step read: the picture itself and its reduced copies. */
  function copiesOf(step: Step & { kind: 'finish' }, options: SideOptions, whole: Size): { base: SideOptions; reduced: SideOptions[] } {
    const { area, sizes } = effectsOf(step, options, whole)
    return {
      base: { ...options, region: options.region && area },
      reduced: [...sizes].map((size) => ({ ...options, size, region: undefined })),
    }
  }

  const matteKey = ({ settings, from, adjust, faceDetail }: StepMask, options: SideOptions, rendering: Rendering<S>) => {
    const drawn = from && [digestOf(from, rendering), movesWith(from) ? options.phase : undefined]
    const longest = options.preview ? options.size : undefined
    return JSON.stringify([settings, adjust, faceDetail, drawn, rendering.plan.seconds, longest, photoKey(rendering.photo)])
  }

  /** Counts one more taker of a drawing. What is kept of it from before is not drawn again. */
  function want(rendering: Rendering<S>, step: Step, options: SideOptions): void {
    const whole = wholeOf(rendering.photo, options)
    const place = placeOf(whole, options.region)
    let places = rendering.jobs.get(step)
    if (!places) rendering.jobs.set(step, (places = new Map()))
    let job = places.get(place)
    if (!job) {
      places.set(place, (job = { options, whole, readers: 0 }))
      const entry = found(rendering.sides, `${step.id} ${step.kind} ${place}`, keyOf(step, rendering, options))
      const made = entry?.value as Made | undefined
      if (made && made.gpu === host.context()) {
        job.made = made
        job.entry = entry
        pin(entry!)
      }
    }
    job.readers++
  }

  /** Counts one more reader of a step's picture. */
  function wantRead(rendering: Rendering<S>, step: Step, options: SideOptions): void {
    let reading = rendering.reads.get(step)
    if (!reading) {
      const at = readingAt(options)
      const entry = found(rendering.sides, `${step.id} ${step.kind} read`, keyOf(step, rendering, at))
      rendering.reads.set(step, (reading = { at, readers: 0, ...(entry && { entry, value: entry.value as Read<S> }) }))
      if (entry) pin(entry)
      else want(rendering, step, at)
    }
    reading.readers++
  }

  /** Finds what drawing `root` takes, from the picture back to what it is made of. */
  function demand(rendering: Rendering<S>, root: Step): void {
    for (const step of stepsOf(root).reverse()) {
      for (const job of rendering.jobs.get(step)?.values() ?? []) {
        if (job.made) continue
        const { options, whole } = job
        if ((step.kind === 'look' || step.kind === 'adjust') && step.from) wantRead(rendering, step.from, options)
        if (step.kind === 'finish') {
          const { base, reduced } = copiesOf(step, options, whole)
          for (const each of [base, ...reduced]) want(rendering, step.from, each)
        }
        if (step.kind !== 'blend') continue
        want(rendering, step.base, options)
        for (const { step: over, mask } of step.over) {
          want(rendering, over, options)
          if (!mask?.from) continue
          const key = matteKey(mask, options, rendering)
          if (rendering.wanted.has(key) || rendering.mattes.has(key)) continue
          const before = !rendering.dry && [...mattes.values()].find((each) => each.key === key)
          if (before) rendering.mattes.set(key, before.matte)
          else {
            rendering.wanted.set(key, mask.from)
            wantRead(rendering, mask.from, options)
          }
        }
      }
    }
  }

  function hold(rendering: Rendering<S>, bytes: number): void {
    rendering.loose += bytes
    rendering.peak = Math.max(rendering.peak, rendering.loose)
  }

  /** One taker has had a drawing; the last one lets go of it. */
  function give(rendering: Rendering<S>, step: Step, options: SideOptions): void {
    const job = jobAt(rendering, step, options)
    if (--job.readers) return
    if (job.entry) unpin(job.entry)
    else {
      release(job.made!.drawn, job.made!.gpu)
      rendering.loose -= bytesOf(job.made!.drawn)
    }
    job.made = undefined
  }

  const readBytes = ({ image }: Photo) => readLayers * image.width * image.height * 4

  function giveRead(rendering: Rendering<S>, step: Step): void {
    const reading = rendering.reads.get(step)!
    if (--reading.readers) return
    if (reading.entry) unpin(reading.entry)
    else {
      if (!rendering.dry) host.drop(reading.value!.source)
      rendering.loose -= readBytes(reading.value!.photo)
    }
    reading.value = undefined
  }

  /** Takes a new drawing into the rendering, kept where its node is. */
  function made(rendering: Rendering<S>, step: Step, job: Job, drawn: Drawn): void {
    const gpu = host.context()
    const value: Made = { drawn, gpu }
    job.made = value
    const place = placeOf(job.whole, job.options.region)
    const entry = rendering.sides && {
      node: step.id,
      key: keyOf(step, rendering, job.options),
      value,
      bytes: bytesOf(drawn),
      drop: () => release(drawn, gpu),
    }
    if (entry && keep(rendering.sides, `${step.id} ${step.kind} ${place}`, entry, rendering.loose)) job.entry = entry
    else hold(rendering, bytesOf(drawn))
  }

  /** Reads the picture of a step, drawn at the size it is read at, as a photo. */
  function readInto(rendering: Rendering<S>, step: Step, reading: Reading<S>): void {
    const { photo, sides, dry } = rendering
    const { at } = reading
    const { drawn } = jobAt(rendering, step, at).made!
    const longest = at.preview ? readSize : undefined
    let value: Read<S>
    if (dry) {
      const { width, height } = drawn.area
      value = { photo: { image: { width, height, data: new Uint8ClampedArray() } }, source: undefined as S }
    } else {
      const pixels = pixelsOf(drawn)
      const { image, crop } = turnedPhoto(photo, longest)
      const source = host.source(crop ?? image)
      // The person is in the pictures made of the photo alone, and lies there as in the photo.
      const given = holdsImage(step) ? { ...photo, mask: undefined, foreground: undefined } : photo
      value = { photo: asPhoto(given, pixels, longest), source }
    }
    reading.value = value
    const bytes = readBytes(value.photo)
    const entry = sides && { node: step.id, key: keyOf(step, rendering, at), value, bytes, drop: () => host.drop(value.source) }
    if (entry && keep(sides, `${step.id} ${step.kind} read`, entry, rendering.loose)) reading.entry = entry
    else hold(rendering, bytes)
    give(rendering, step, at)
  }

  /** Draws every drawing asked of a step, after what it takes in. */
  async function produce(rendering: Rendering<S>, step: Step): Promise<void> {
    if (rendering.produced.has(step)) return
    rendering.produced.add(step)
    const todo = [...(rendering.jobs.get(step)?.values() ?? [])].filter((job) => !job.made)
    if (todo.length) {
      if (step.kind === 'blend') await blended(rendering, step, todo)
      else {
        for (const input of inputsOf(step)) await produce(rendering, input)
        for (const job of todo) {
          const area = job.options.region ?? { x: 0, y: 0, ...job.whole }
          made(rendering, step, job, rendering.dry ? { area, image: undefined as never } : await nodeAt(step, job, rendering))
          if (step.kind === 'finish') {
            const { base, reduced } = copiesOf(step, job.options, job.whole)
            for (const each of [base, ...reduced]) give(rendering, step.from, each)
          } else if ((step.kind === 'look' || step.kind === 'adjust') && step.from) {
            giveRead(rendering, step.from)
          }
        }
      }
    }
    const reading = rendering.reads.get(step)
    if (reading && !reading.value) readInto(rendering, step, reading)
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

  async function nodeAt(step: Exclude<Step, { kind: 'blend' }>, { options, whole }: Job, rendering: Rendering<S>): Promise<Drawn> {
    const { photo, sides, plan, reads } = rendering
    switch (step.kind) {
      case 'empty':
        return host.place(
          { image: { width: 1, height: 1, data: new Uint8ClampedArray(4) }, at: [0, 0], drawn: [whole.width, whole.height] },
          options.region ?? { x: 0, y: 0, ...whole },
        )
      case 'photo':
      case 'image':
        return placed(step, options, whole, photo)
      case 'adjust': {
        const input = step.from && reads.get(step.from)!.value!
        const developing = { adjust: step.adjust, faceDetail: step.faceDetail }
        const adjusted = await host.developed(input?.photo ?? photo, chainOf(plan, developing), options, input?.source)
        return host.place({ image: adjusted, at: [0, 0], drawn: [whole.width, whole.height] }, options.region ?? { x: 0, y: 0, ...whole })
      }
      case 'look': {
        const phase = options.phase !== undefined && movesIn(step.recipe, registry) ? options.phase : undefined
        const own = { ...options, phase, owner: sides && `${sides.owner} ${step.id}` }
        if (!step.from) return host.paint(photo, step.recipe, own)
        const input = reads.get(step.from)!.value!
        return host.paint(input.photo, step.recipe, own, input.source)
      }
      case 'finish':
        return finished(step, options, whole, rendering)
    }
  }

  async function matteFor(
    mask: StepMask,
    options: SideOptions,
    rendering: Rendering<S>,
    at?: { owner: string; node: string; input: number },
  ): Promise<Matte | undefined> {
    const { photo, plan, dry } = rendering
    const { settings, from, adjust, faceDetail } = mask
    const key = matteKey(mask, options, rendering)
    const slot = at && `${at.owner} ${at.node} ${at.input} ${options.preview ? options.size : undefined}`
    let matte = rendering.mattes.get(key) ?? (dry ? undefined : [...mattes.values()].find((each) => each.key === key)?.matte)
    if (!matte) {
      // A mask of the same content may read another step, which draws the same; one read is asked
      // for, of the step that was met first.
      const source = from && rendering.wanted.get(key)!
      if (source) await produce(rendering, source)
      const input = source && rendering.reads.get(source)!.value!
      if (dry) {
        const { width, height } = wholeOf(photo, { ...options, size: readSize })
        matte = { width, height, data: new Uint8Array() }
        hold(rendering, width * height)
      } else {
        const recipe: Recipe = { ...chainOf(plan, { adjust, faceDetail }), backdrop: 'palette' }
        matte = await host.matte(input?.photo ?? photo, recipe, settings, options, input?.source)
        hold(rendering, matte.data.byteLength)
      }
      if (source) giveRead(rendering, source)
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
  async function blended(rendering: Rendering<S>, step: Step & { kind: 'blend' }, todo: readonly Job[]): Promise<void> {
    const at = rendering.sides?.nodes.includes(step.id) ? { owner: rendering.sides.owner, node: step.id } : undefined
    if (at && !step.over.some(({ mask }) => mask)) {
      for (const [key, entry] of mattes) if (entry.owner === at.owner && entry.node === at.node) mattes.delete(key)
    }
    const found: (Matte | undefined)[][] = []
    for (const { options } of todo) {
      const own: (Matte | undefined)[] = []
      for (const [input, { mask }] of step.over.entries()) {
        own.push(mask && (await matteFor(mask, options, rendering, at && { ...at, input })))
      }
      found.push(own)
    }

    await produce(rendering, step.base)
    const unders: Made[] = todo.map(({ options }) => jobAt(rendering, step.base, options).made!)
    for (const [i, over] of step.over.entries()) {
      await produce(rendering, over.step)
      for (const [j, { options, whole }] of todo.entries()) {
        const under = unders[j]!
        const second = jobAt(rendering, over.step, options).made!
        const drawn: Drawn = rendering.dry
          ? { area: under.drawn.area, image: undefined as never }
          : blend(under.drawn, second.drawn, over, step.seed, found[j]![i], whole)
        const next = { drawn, gpu: host.context() }
        rendering.scratch.add(next)
        hold(rendering, bytesOf(drawn))
        // The first lies on a drawing of a step, the others on what the merge itself has made.
        if (rendering.scratch.delete(under)) {
          release(under.drawn, under.gpu)
          rendering.loose -= bytesOf(under.drawn)
        } else {
          give(rendering, step.base, options)
        }
        give(rendering, over.step, options)
        unders[j] = next
      }
    }
    for (const [j, job] of todo.entries()) {
      const under = unders[j]!
      rendering.scratch.delete(under)
      rendering.loose -= bytesOf(under.drawn)
      made(rendering, step, job, under.drawn)
    }
  }

  /** Effects and texts over the picture of another step. */
  async function finished(step: Step & { kind: 'finish' }, options: SideOptions, whole: Size, rendering: Rendering<S>): Promise<Drawn> {
    const copies = copiesOf(step, options, whole)
    const drawnAt = (each: SideOptions) => jobAt(rendering, step.from, each).made!.drawn
    const base = drawnAt(copies.base)
    const reduced = copies.reduced.map((each) => ({ drawn: drawnAt(each), ...fitSize(whole, each.size) }))
    const resized: Drawn[] = []
    try {
      const recipe = chainOf(rendering.plan, undefined, step)
      return await host.effects(rendering.photo, recipe, options, (width, height) => {
        if (width === whole.width && height === whole.height) return base
        const near = reduced.find((small) => Math.abs(small.width - width) < 2 && Math.abs(small.height - height) < 2) ?? reduced[0]
        const source = near?.drawn ?? base
        if (source.area.width === width && source.area.height === height) return source
        const sized = fitted(source, width, height)
        resized.push(sized)
        return sized
      })
    } finally {
      for (const each of resized) release(each, host.context())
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

  function newRendering(photo: Photo, plan: Plan, sides: Sides | undefined, dry = false): Rendering<S> {
    return {
      photo,
      plan,
      sides,
      dry,
      jobs: new Map(),
      reads: new Map(),
      mattes: new Map(),
      wanted: new Map(),
      produced: new Set(),
      digests: new Map(),
      scratch: new Set(),
      loose: 0,
      peak: 0,
    }
  }

  /** Lets go of what a rendering still holds, which is something only when it has failed. */
  function end({ jobs, reads, scratch, dry }: Rendering<S>) {
    if (dry) return
    for (const places of jobs.values()) {
      for (const { made, entry } of places.values()) if (made && !entry) release(made.drawn, made.gpu)
    }
    for (const made of scratch) release(made.drawn, made.gpu)
    for (const { value, entry } of reads.values()) if (value && !entry) host.drop(value.source)
    pinned.clear()
    trim(0)
  }

  function clear() {
    for (const [owner, slots] of kept) for (const slot of slots.keys()) drop(owner, slot)
    kept.clear()
    mattes.clear()
    pinned.clear()
  }

  /**
   * Draws the plan's picture and hands it to `take` before what was drawn for it is let go of.
   * With a region, `area` of the drawing may be larger.
   */
  function draw<T>(photo: Photo, plan: Plan, options: SideOptions, sides: Sides | undefined, take: (drawn: Drawn) => T): Promise<T> {
    return alone(async () => {
      // In the queue, so that pictures come in the order they were asked for.
      if (plan.limited) await check(photo, plan, options)
      const rendering = newRendering(photo, plan, sides)
      try {
        want(rendering, plan.out, options)
        demand(rendering, plan.out)
        await produce(rendering, plan.out)
        const result = take(jobAt(rendering, plan.out, options).made!.drawn)
        give(rendering, plan.out, options)
        return result
      } finally {
        end(rendering)
      }
    })
  }

  /**
   * The most bytes that drawing a plan holds at once: its drawings, the pictures read of them and
   * its masks, by the same steps as the drawing takes and with nothing kept from before.
   */
  async function cost(photo: Photo, plan: Plan, options: SideOptions): Promise<number> {
    const rendering = newRendering(photo, plan, undefined, true)
    want(rendering, plan.out, options)
    demand(rendering, plan.out)
    await produce(rendering, plan.out)
    return rendering.peak
  }

  /** Refuses a plan that takes too much memory at a size, before anything of it is drawn. */
  async function check(photo: Photo, plan: Plan, options: SideOptions): Promise<void> {
    const bytes = await cost(photo, plan, options)
    if (bytes <= memoryBudget) return
    const { width, height } = wholeOf(photo, options)
    const megabytes = (value: number) => Math.round(value / (1024 * 1024))
    throw new RecipeError(
      'nodes',
      `take ${megabytes(bytes)} MB at ${width}×${height}px, and a rendering may take ${megabytes(memoryBudget)} MB: draw it smaller, or merge one input after another instead of merges into merges`,
    )
  }

  return {
    draw,
    read: pixelsOf,
    cost,
    matte: (photo: Photo, plan: Plan, mask: StepMask) =>
      alone(async () => {
        const rendering = newRendering(photo, plan, undefined)
        const options = { size: 0, tileSize: tile }
        try {
          if (mask.from) {
            wantRead(rendering, mask.from, options)
            rendering.wanted.set(matteKey(mask, options, rendering), mask.from)
            demand(rendering, mask.from)
          }
          return (await matteFor(mask, options, rendering))!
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
