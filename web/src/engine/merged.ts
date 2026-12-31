/**
 * Draws a merged picture: each look as it would be drawn alone, two at a time laid over one
 * another through their mask, and the effects of each merge over what that gives. What was drawn
 * for the screen is kept by node, so that a change to one side draws that side again and no other.
 */
import { fitSize } from './geometry'
import { allParams, type Registry } from './effect'
import type { Gpu, Target } from './gpu'
import type { Matte } from './matte'
import { looksIn, movesIn, nodeById, secondsIn, sideRecipe, type MergedRecipe, type MergeMask, type MergeNode } from './merge'
import { blends, type Recipe } from './recipe'
import type { Photo } from './renderer'
import { mergeShader } from './shaders'
import { margin, planTiles } from './tiles'
import { turnedPhoto } from './turn'
import { resample } from './sample'
import type { Rect } from './bitmap'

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

/** What the renderer does for a merged picture. */
export interface MergeHost {
  registry: Registry
  context(): Gpu
  /** A recipe drawn as it is alone. */
  paint(photo: Photo, recipe: Recipe, options: SideOptions): Promise<Drawn>
  /** The post effects of `recipe` over pictures that `base` has at the sizes they are read at. */
  effects(photo: Photo, recipe: Recipe, options: SideOptions, base: (width: number, height: number) => Drawn): Promise<Drawn>
  matte(photo: Photo, recipe: Recipe, mask: MergeMask, options: SideOptions): Promise<Matte>
  /** Lets go of what was kept for an owner. */
  forget(owner: string): void
}

/** Which drawings to keep: under whose name, and of which nodes; all other nodes' are let go of. */
export interface Sides {
  owner: string
  nodes: readonly string[]
}

interface Kept {
  gpu: Gpu
  node: string
  key: string
  drawn: Drawn
  bytes: number
}

/** A drawing, and what says that another would be the same. */
interface Made {
  drawn: Drawn
  key: string
  /** The context it was drawn in, which alone can release it: it may be replaced during a rendering. */
  gpu: Gpu
  /** Not kept, so that whoever asked for it releases it. */
  temporary: boolean
}

/** What one rendering has drawn that it may ask for again. */
interface Rendering {
  /** The longest edge asked of the rendering itself; effects read copies of other sizes. */
  size: number
  nodes: Map<string, Made>
  mattes: Map<string, Matte>
}

/** Bytes of drawings kept for the next rendering. */
const budget = 192 * 1024 * 1024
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

const bytesOf = ({ area }: Drawn) => area.width * area.height * 4

/** A rectangle with `by` pixels more on every side, within the picture. */
function grown({ x, y, width, height }: Rect, by: number, whole: { width: number; height: number }): Rect {
  const [left, top] = [Math.max(0, x - by), Math.max(0, y - by)]
  return { x: left, y: top, width: Math.min(whole.width, x + width + by) - left, height: Math.min(whole.height, y + height + by) - top }
}

export function createMerger(host: MergeHost) {
  const { registry } = host
  /** By owner and slot, the latest used last. */
  const kept = new Map<string, Map<string, Kept>>()
  /** By owner, node and size, the mask last drawn there. */
  const mattes = new Map<string, { owner: string; node: string; key: string; matte: Matte }>()
  /** One rendering at a time, so that none releases what another still reads. */
  let queue: Promise<unknown> = Promise.resolve()

  function release(drawn: Drawn, gpu: Gpu) {
    // What a lost context held went with it.
    if ('target' in drawn && gpu === host.context()) gpu.release([drawn.target], [])
  }

  function drop(owner: string, slot: string) {
    const slots = kept.get(owner)
    const entry = slots?.get(slot)
    if (!entry) return
    release(entry.drawn, entry.gpu)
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

  /** The kept drawing of a slot, if it still is what `key` says. */
  function found(sides: Sides | undefined, slot: string, key: string): Made | undefined {
    const slots = sides && kept.get(sides.owner)
    const entry = slots?.get(slot)
    if (!entry || entry.key !== key || entry.gpu !== host.context()) return
    slots!.delete(slot)
    slots!.set(slot, entry)
    return { drawn: entry.drawn, key, gpu: entry.gpu, temporary: false }
  }

  function keep(sides: Sides | undefined, slot: string, node: string, key: string, drawn: Drawn): Made {
    const gpu = host.context()
    if (!sides || !sides.nodes.includes(node)) return { drawn, key, gpu, temporary: true }
    drop(sides.owner, slot)
    let slots = kept.get(sides.owner)
    if (!slots) kept.set(sides.owner, (slots = new Map()))
    slots.set(slot, { gpu, node, key, drawn, bytes: bytesOf(drawn) })
    return { drawn, key, gpu, temporary: false }
  }

  const done = ({ drawn, gpu, temporary }: Made) => {
    if (temporary) release(drawn, gpu)
  }

  /** The size of the whole picture, as the renderer takes it from the photo. */
  function wholeOf(photo: Photo, { size, preview }: SideOptions) {
    const { image, crop } = turnedPhoto(photo, preview ? size : undefined)
    return fitSize(crop ?? image, size)
  }

  const slotOf = (node: string, { width, height }: { width: number; height: number }, region: Rect | undefined) =>
    `${node} ${width}×${height}${region ? ` ${region.x},${region.y},${region.width},${region.height}` : ''}`

  async function look(photo: Photo, recipe: Recipe, node: string, options: SideOptions, sides: Sides | undefined): Promise<Made> {
    const moving = options.phase !== undefined && movesIn(recipe, registry)
    const own = { ...options, phase: moving ? options.phase : undefined, owner: sides && `${sides.owner} ${node}` }
    const slot = slotOf(node, wholeOf(photo, options), options.region)
    const key = JSON.stringify([recipe, own.size, own.tileSize, own.preview, own.phase, photoKey(photo)])
    return found(sides, slot, key) ?? keep(sides, slot, node, key, await host.paint(photo, recipe, own))
  }

  async function matteFor(
    photo: Photo,
    picture: MergedRecipe,
    mask: MergeMask,
    options: SideOptions,
    rendering: Rendering,
    at?: { owner: string; node: string },
  ): Promise<Matte> {
    const { adjust, faceDetail } = picture
    const longest = options.preview ? options.size : undefined
    const key = JSON.stringify([mask, adjust, faceDetail, longest, photoKey(photo)])
    const slot = at && `${at.owner} ${at.node} ${longest}`
    let matte = rendering.mattes.get(key) ?? [...mattes.values()].find((each) => each.key === key)?.matte
    if (!matte) {
      const recipe: Recipe = { ...chainOf(picture, []), backdrop: 'palette' }
      matte = await host.matte(photo, recipe, mask, options)
    }
    rendering.mattes.set(key, matte)
    if (at && slot) {
      mattes.delete(slot)
      mattes.set(slot, { ...at, key, matte })
      if (mattes.size > 8) mattes.delete(mattes.keys().next().value!)
    }
    return matte
  }

  /** What the effects of a merge are drawn as: a recipe of them alone. */
  function chainOf(picture: MergedRecipe, post: MergeNode['post'], seed = 1): Recipe {
    const [first] = looksIn(picture)
    return {
      ...first!,
      adjust: picture.adjust,
      faceDetail: picture.faceDetail,
      style: { id: registry.styles[0]!.id, params: {} },
      layers: [],
      texts: [],
      post,
      seed,
      backdrop: 'transparent',
      motion: { seconds: secondsIn(picture), effects: [] },
    }
  }

  /** `over` laid on `under`, both of the same area. */
  function blend(under: Drawn, over: Drawn, node: MergeNode, matte: Matte | undefined, whole: { width: number; height: number }): Drawn {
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
        { seed: node.seed, grid: [1, 1] },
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
   * A node drawn once in a rendering for each size and area asked for. What more than one merge
   * takes in, and the reduced copies that effects read, stay until the rendering ends.
   */
  async function node(
    photo: Photo,
    picture: MergedRecipe,
    id: string,
    options: SideOptions,
    sides: Sides | undefined,
    rendering: Rendering,
  ): Promise<Made> {
    const slot = slotOf(id, wholeOf(photo, options), options.region)
    const held = rendering.nodes.get(slot)
    if (held) return { ...held, temporary: false }
    const made = await nodeAt(photo, picture, id, options, sides, rendering)
    const uses = picture.nodes.reduce((sum, each) => sum + (each.type === 'merge' ? each.inputs.filter((input) => input === id).length : 0), 0)
    if (uses < 2 && options.size === rendering.size) return made
    // What the merger keeps is its own to release, after the rendering.
    rendering.nodes.set(slot, made)
    return { ...made, temporary: false }
  }

  async function nodeAt(
    photo: Photo,
    picture: MergedRecipe,
    id: string,
    options: SideOptions,
    sides: Sides | undefined,
    rendering: Rendering,
  ): Promise<Made> {
    const each = nodeById(picture, id)
    if (each.type === 'look') return look(photo, sideRecipe(picture, each), id, options, sides)

    const whole = wholeOf(photo, options)
    const unit = Math.max(whole.width, whole.height)
    const effects = each.post.map((step) => {
      const effect = registry.post.find((effect) => effect.id === step.id)!
      return { step: { ...step, params: allParams(effect.params, step.params) }, effect }
    })
    const reaches = effects.flatMap(({ step, effect }) => effect.passes.map((pass) => pass.reach?.(step.params) ?? 0))
    const region = options.region
    const area = grown(region ?? { x: 0, y: 0, ...whole }, margin(reaches, unit), whole)
    const slot = slotOf(id, whole, region)
    const at = sides?.nodes.includes(id) ? { owner: sides.owner, node: id } : undefined
    if (at && !each.mask) {
      for (const [key, entry] of mattes) if (entry.owner === at.owner && entry.node === id) mattes.delete(key)
    }
    const matte = each.mask && (await matteFor(photo, picture, each.mask, options, rendering, at))

    /** The two inputs laid over one another at one size, or what `slot` still holds of them. */
    const merged = async (at: SideOptions, size: { width: number; height: number }, slot?: string): Promise<Made> => {
      const inputs: Made[] = []
      // The inputs are let go of also when the other one or the blend fails, as after a lost context.
      try {
        for (const input of each.inputs) inputs.push(await node(photo, picture, input, at, sides, rendering))
        const [first, second] = inputs as [Made, Made]
        const key = JSON.stringify([first.key, second.key, each.blend, each.opacity, each.mask])
        return (
          (slot !== undefined && found(sides, slot, key)) || {
            drawn: blend(first.drawn, second.drawn, each, matte, size),
            key,
            gpu: host.context(),
            temporary: true,
          }
        )
      } finally {
        for (const input of inputs) done(input)
      }
    }

    const full = { ...options, region: region && area }
    if (!effects.length) {
      const made = await merged(full, whole, slot)
      return made.temporary ? keep(sides, slot, id, made.key, made.drawn) : made
    }

    // Effects that read a reduced copy of the whole picture have it drawn at that size.
    const gpu = host.context()
    const sizes = new Set(
      effects.flatMap(({ effect }) => {
        const own = effect.passes.flatMap(({ reduced }) => (reduced ? [reduced === true ? 512 : reduced] : []))
        return own.length ? [Math.min(Math.max(...own), unit, gpu.maxTexture)] : []
      }),
    )
    const base = await merged(full, whole)
    const reduced: { made: Made; width: number; height: number }[] = []
    try {
      for (const size of sizes) {
        const small = fitSize(whole, size)
        reduced.push({ made: await merged({ ...options, size, region: undefined }, wholeOf(photo, { ...options, size })), ...small })
      }
      const moving = options.phase !== undefined
      const key = JSON.stringify([base.key, reduced.map(({ made }) => made.key), each.post, each.seed, moving && options.phase, secondsIn(picture), options.tileSize])
      const same = found(sides, slot, key)
      if (same) return same
      const resized: Drawn[] = []
      const drawn = await host.effects(photo, chainOf(picture, each.post, each.seed), options, (width, height) => {
        if (width === whole.width && height === whole.height) return base.drawn
        const near = reduced.find((small) => Math.abs(small.width - width) < 2 && Math.abs(small.height - height) < 2) ?? reduced[0]
        const source = near?.made.drawn ?? base.drawn
        if (source.area.width === width && source.area.height === height) return source
        const sized = fitted(source, width, height)
        resized.push(sized)
        return sized
      })
      for (const each of resized) release(each, host.context())
      return keep(sides, slot, id, key, drawn)
    } finally {
      done(base)
      for (const { made } of reduced) done(made)
    }
  }

  /** A drawing of the whole picture at another size, which rounding or a limit of the card asks for. */
  function fitted(drawn: Drawn, width: number, height: number): Drawn {
    const image = resample(read(drawn), width, height)
    return { area: { x: 0, y: 0, width, height }, image: new ImageData(new Uint8ClampedArray(image.data), width, height) }
  }

  function read(drawn: Drawn): ImageData {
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

  const newRendering = (size: number): Rendering => ({ size, nodes: new Map(), mattes: new Map() })

  /** Runs `work` alone, and once more when the graphics context is lost during it. */
  function alone<T>(work: () => Promise<T>): Promise<T> {
    const run = async () => {
      for (let attempt = 1; ; attempt++) {
        const gpu = host.context()
        try {
          return await work()
        } catch (error) {
          const lost = gpu.gl.isContextLost()
          if (lost) kept.clear()
          if (!lost || attempt > 1) throw error
        }
      }
    }
    const next = queue.then(run)
    queue = next.catch(() => {})
    return next
  }

  /**
   * Draws the picture, or the look that `self` of `sides` names, and hands it to `take` before
   * what was drawn for it is let go of. With a region, `area` of the drawing may be larger.
   */
  function draw<T>(
    photo: Photo,
    picture: MergedRecipe | { look: Recipe; node: string },
    options: SideOptions,
    sides: Sides | undefined,
    take: (drawn: Drawn) => T,
  ): Promise<T> {
    return alone(async () => {
      const rendering = newRendering(options.size)
      try {
        const made =
          'look' in picture
            ? await look(photo, picture.look, picture.node, options, sides)
            : await node(photo, picture, picture.nodes.at(-1)!.id, options, sides, rendering)
        try {
          return take(made.drawn)
        } finally {
          done(made)
        }
      } finally {
        for (const held of rendering.nodes.values()) done(held)
        trim()
      }
    })
  }

  return {
    draw,
    read,
    matte: (photo: Photo, picture: MergedRecipe, mask: MergeMask) =>
      alone(() => matteFor(photo, picture, mask, { size: 0, tileSize: tile }, newRendering(0))),
    retain,
    /** The bytes of the drawings and masks kept. */
    get bytes(): number {
      return held() + [...new Set([...mattes.values()].map(({ matte }) => matte))].reduce((sum, { data }) => sum + data.byteLength, 0)
    },
    clear(): void {
      for (const [owner, slots] of kept) for (const slot of slots.keys()) drop(owner, slot)
      kept.clear()
      mattes.clear()
    },
  }
}
