/**
 * A picture merged out of finished ones. It is version 2 of the recipe format: a list of nodes,
 * each a look, drawn as a recipe of its own, or a merge of two nodes listed before it, so that no
 * loop can form. The last node is the picture, and every other one goes into it. How the photo is
 * developed and how long a loop lasts are the same for all, and stand beside the list.
 */
import type { Registry } from './effect'
import { loopSeconds } from './motion'
import { blends, choice, number, object, or, postSteps, RecipeError, type Blend, type Fields, type PostStep, type Recipe, type Motion } from './recipe'

/** How many merges one picture holds. */
export const maxMerges = 4
/** How many looks. */
export const maxLooks = 4

export const maskSources = ['person', 'background', 'light', 'dark', 'gradient', 'shape'] as const
export type MaskSource = (typeof maskSources)[number]

/** A line painted by hand. */
export interface ShapeStroke {
  /** Takes away from the shape instead of adding to it. */
  erase: boolean
  /** As a share of the picture's longer side. */
  radius: number
  /** `x, y` pairs as shares of the picture's width and height. */
  points: readonly number[]
}

/** Where the second input of a merge shows over the first. */
export interface MergeMask {
  source: MaskSource
  invert: boolean
  /** 0 is a hard edge, 1 the softest one. */
  softness: number
  /** Of a gradient: its direction in degrees as in CSS. */
  angle?: number
  /** Of a gradient. */
  shape?: 'linear' | 'radial'
  /** Of a painted shape. */
  strokes?: readonly ShapeStroke[]
}

export const mostStrokes = 100
export const mostPoints = 4000
export const brushRadius = { min: 0.002, max: 0.5 } as const

/** The softness a mask of each source has where none is said. */
export const usualSoftness: Readonly<Record<MaskSource, number>> = {
  person: 0,
  background: 0,
  light: 0.2,
  dark: 0.2,
  gradient: 1,
  shape: 0,
}

/** What a look node holds of a recipe: all but what the whole picture shares. */
export type LookFields = Omit<Recipe, 'version' | 'adjust' | 'faceDetail' | 'motion'> & {
  /** Without a loop length, which is the whole picture's. */
  motion?: Pick<Motion, 'effects'>
}

export type LookNode = { id: string; type: 'look' } & LookFields

export interface MergeNode {
  id: string
  type: 'merge'
  /** The one below, and the one laid over it through the mask. */
  inputs: readonly [string, string]
  blend: Blend
  opacity: number
  mask?: MergeMask
  /** Effects over the merged picture, in their fixed order. */
  post: readonly PostStep[]
  seed: number
}

export type PictureNode = LookNode | MergeNode

export interface MergedRecipe {
  version: 2
  adjust: Recipe['adjust']
  faceDetail: number
  /** The loop's length, which every node moves in. Left out at its default. */
  seconds?: number
  nodes: readonly PictureNode[]
}

export type AnyRecipe = Recipe | MergedRecipe

/** Takes any picture, a graph too, by its version. */
export const isMerged = (recipe: { version: number }): recipe is MergedRecipe => recipe.version === 2

export const nodeById = ({ nodes }: MergedRecipe, id: string): PictureNode => nodes.find((node) => node.id === id)!

export const secondsIn = (recipe: AnyRecipe): number =>
  (isMerged(recipe) ? recipe.seconds : recipe.motion?.seconds) ?? loopSeconds.default

/** A look node as the recipe it is drawn as. */
export function sideRecipe(picture: MergedRecipe, node: LookNode): Recipe {
  const { id: _, type: __, motion, ...fields } = node
  const seconds = secondsIn(picture)
  const effects = motion?.effects ?? []
  return {
    version: 1,
    adjust: picture.adjust,
    faceDetail: picture.faceDetail,
    ...fields,
    ...((effects.length > 0 || seconds !== loopSeconds.default) && { motion: { seconds, effects } }),
  }
}

/** The recipes a picture is made of, from the first to the last; a recipe without a merge is its own. */
export const looksIn = (recipe: AnyRecipe): Recipe[] =>
  isMerged(recipe)
    ? recipe.nodes.flatMap((node) => (node.type === 'look' ? [sideRecipe(recipe, node)] : []))
    : [recipe]

/** Whether anything of a recipe changes with the phase. */
export function movesIn(recipe: Recipe, registry: Registry): boolean {
  const rated = (effects: readonly { id: string; params: readonly { id: string; motion?: unknown }[] }[], step: { id: string; params: Record<string, unknown> }) =>
    effects.find(({ id }) => id === step.id)?.params.some((param) => param.motion && Number(step.params[param.id]) > 0) === true
  return (
    [recipe.style, ...(recipe.layers ?? []).map((layer) => layer.style)].some((style) => rated(registry.styles, style)) ||
    recipe.post.some((step) => rated(registry.post, step)) ||
    (recipe.motion?.effects ?? []).some((step) => rated(registry.motion, step))
  )
}

export const longestId = 40

export function identifier(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value || value.length > longestId) {
    throw new RecipeError(field, `must be text of 1 to ${longestId} characters`)
  }
  return value
}

export function flag(value: unknown, field: string): boolean {
  if (typeof value !== 'boolean') throw new RecipeError(field, 'must be true or false')
  return value
}

function strokes(value: unknown, field: string): readonly ShapeStroke[] {
  if (!Array.isArray(value) || value.length > mostStrokes) {
    throw new RecipeError(field, `must be a list of at most ${mostStrokes} strokes`)
  }
  let points = 0
  return Array.from(value, (each: unknown, i) => {
    const at = `${field}[${i}]`
    const given = object(each, at, ['erase', 'radius', 'points'])
    const list = given.points
    if (!Array.isArray(list) || !list.length || list.length % 2) {
      throw new RecipeError(`${at}.points`, 'must be a list of x, y pairs')
    }
    points += list.length / 2
    if (points > mostPoints) throw new RecipeError(field, `must hold at most ${mostPoints} points in all`)
    return {
      erase: flag(or(given.erase, false), `${at}.erase`),
      radius: number(given.radius, `${at}.radius`, brushRadius.min, brushRadius.max),
      points: Array.from(list, (point: unknown, j) => number(point, `${at}.points[${j}]`, -1, 2)),
    }
  })
}

export function parseMask(value: unknown, field: string): MergeMask {
  const source = choice((value as Fields | null)?.source, `${field}.source`, maskSources)
  const own = source === 'gradient' ? ['angle', 'shape'] : source === 'shape' ? ['strokes'] : []
  const given = object(value, field, ['source', 'invert', 'softness', ...own])
  return {
    source,
    invert: flag(or(given.invert, false), `${field}.invert`),
    softness: number(or(given.softness, usualSoftness[source]), `${field}.softness`, 0, 1),
    ...(source === 'gradient' && {
      angle: number(or(given.angle, 90), `${field}.angle`, 0, 360),
      shape: choice(or(given.shape, 'linear'), `${field}.shape`, ['linear', 'radial']),
    }),
    ...(source === 'shape' && { strokes: strokes(or(given.strokes, []), `${field}.strokes`) }),
  }
}

/** The fields of a look node that say what the whole picture does. */
const shared = ['version', 'adjust', 'faceDetail'] as const

function lookNode(node: Fields, field: string, seconds: number, read: (input: unknown) => Recipe): LookFields {
  const { id: _, type: __, motion, ...fields } = node
  const own = shared.find((key) => key in fields)
  if (own) throw new RecipeError(`${field}.${own}`, 'is set for the whole picture, beside the nodes')
  const moving = object(motion, `${field}.motion`, ['effects', 'seconds'])
  // Merged pictures were once saved with the picture's loop length in their looks too.
  if (moving.seconds !== undefined && moving.seconds !== seconds) {
    throw new RecipeError(`${field}.motion.seconds`, 'is set for the whole picture, as seconds')
  }
  try {
    const { version: ___, adjust: ____, faceDetail: _____, motion: moved, ...parsed } = read({
      ...fields,
      version: 1,
      ...(motion !== undefined && { motion: { ...moving, seconds } }),
    })
    return { ...parsed, ...(moved?.effects.length && { motion: { effects: moved.effects } }) }
  } catch (error) {
    if (!(error instanceof RecipeError)) throw error
    // A text is named by what it says, which its node still has to be told of.
    throw new RecipeError(`${field}.${error.field}`, error.message.slice(error.field.length + 2))
  }
}

function mergeNode(node: Fields, field: string, before: ReadonlySet<string>, registry: Registry): Omit<MergeNode, 'id' | 'type'> {
  const given = object(node, field, ['id', 'type', 'inputs', 'blend', 'opacity', 'mask', 'post', 'seed'])
  const { inputs } = given
  if (!Array.isArray(inputs) || inputs.length !== 2) throw new RecipeError(`${field}.inputs`, 'must name two nodes')
  const [first, second] = Array.from(inputs, (input: unknown, i) => {
    const at = `${field}.inputs[${i}]`
    if (!before.has(input as string)) throw new RecipeError(at, 'must name a node listed before this one, so that no loop can form')
    return input as string
  })
  if (first === second) throw new RecipeError(`${field}.inputs`, 'must name two different nodes')
  let steps: PostStep[]
  try {
    steps = postSteps(given.post, registry)
  } catch (error) {
    if (!(error instanceof RecipeError)) throw error
    throw new RecipeError(`${field}.${error.field}`, error.message.slice(error.field.length + 2))
  }
  return {
    inputs: [first!, second!],
    blend: choice(or(given.blend, 'normal'), `${field}.blend`, blends),
    opacity: number(or(given.opacity, 1), `${field}.opacity`, 0, 1),
    ...(given.mask !== undefined && { mask: parseMask(given.mask, `${field}.mask`) }),
    post: steps,
    seed: number(or(given.seed, 1), `${field}.seed`, 0, 0xffffffff, true),
  }
}

/**
 * Checks a merged recipe from outside and fills in what it leaves out. `read` checks the recipe of
 * one look.
 */
export function parseMerged(input: unknown, registry: Registry, read: (input: unknown) => Recipe): MergedRecipe {
  const recipe = object(input, 'recipe', ['version', 'adjust', 'faceDetail', 'seconds', 'nodes'])
  if (recipe.version !== 2) throw new RecipeError('version', 'must be 2')
  const seconds = number(or(recipe.seconds, loopSeconds.default), 'seconds', loopSeconds.min, loopSeconds.max, true)
  const { adjust, faceDetail } = read({ version: 1, style: { id: registry.styles[0]!.id }, adjust: recipe.adjust, faceDetail: recipe.faceDetail })
  const list = recipe.nodes
  const most = maxLooks + maxMerges
  if (!Array.isArray(list) || !list.length) throw new RecipeError('nodes', 'must be a list of looks and merges')
  const merges = list.filter((node) => (node as Fields | null)?.type === 'merge').length
  if (merges > maxMerges) throw new RecipeError('nodes', `hold ${merges} merges, and a picture takes ${maxMerges} at most`)
  if (!merges) throw new RecipeError('nodes', 'hold no merge; a picture without one is a recipe of version 1')
  const looks = list.filter((node) => (node as Fields | null)?.type === 'look').length
  if (looks > maxLooks) throw new RecipeError('nodes', `hold ${looks} looks, and a picture takes ${maxLooks} at most`)
  if (list.length > most) throw new RecipeError('nodes', `must be at most ${most}`)

  const ids = new Set<string>()
  const used = new Set<string>()
  const nodes = Array.from(list, (each: unknown, i): PictureNode => {
    const field = `nodes[${i}]`
    if (typeof each !== 'object' || each === null || Array.isArray(each)) throw new RecipeError(field, 'must be an object')
    const node = each as Fields
    const type = choice(node.type, `${field}.type`, ['look', 'merge'])
    const id = identifier(node.id, `${field}.id`)
    if (ids.has(id)) throw new RecipeError(`${field}.id`, `${JSON.stringify(id)} is already taken`)
    const parsed: PictureNode =
      type === 'look'
        ? { id, type, ...lookNode(node, field, seconds, read) }
        : { id, type, ...mergeNode(node, field, ids, registry) }
    if (parsed.type === 'merge') for (const taken of parsed.inputs) used.add(taken)
    ids.add(id)
    return parsed
  })
  const last = nodes.at(-1)!
  if (last.type !== 'merge') throw new RecipeError(`nodes[${nodes.length - 1}]`, 'must be a merge: the last node is the picture')
  const unused = nodes.findIndex((node) => node !== last && !used.has(node.id))
  if (unused >= 0) throw new RecipeError(`nodes[${unused}]`, 'is not used: nothing takes it into the picture')
  return { version: 2, adjust, faceDetail, ...(seconds !== loopSeconds.default && { seconds }), nodes }
}
