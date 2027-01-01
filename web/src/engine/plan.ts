/**
 * A graph or a merged recipe as the steps that draw it. Nodes that one rendering can draw are
 * joined: a style takes the adjustments before it and the texts and effects behind it, as a
 * recipe of version 1 does. What a node draws depends on the nodes wired into it alone, so a
 * second wire from a node never changes it. What a recipe of version 1 or 2 can say is found
 * here too.
 */
import type { Params, Registry } from './effect'
import { loopOf, wiresOf, type Graph, type GraphNode, type NodeOf } from './graph'
import { longestId, parseMerged, secondsIn, sideRecipe, type MergedRecipe, type MergeMask, type MergeNode } from './merge'
import { maxTexts, RecipeError, type Blend, type PostStep, type Recipe, type Text } from './recipe'

/** The photo's development: what an adjust node says, or what a recipe has without one. */
export interface Developing {
  adjust: Params
  faceDetail: number
}

export interface StepMask extends Developing {
  settings: MergeMask
  /** The drawn picture whose light and dark areas are taken; the developed photo without one. */
  from?: Step
}

export interface Over {
  step: Step
  blend: Blend
  opacity: number
  mask?: StepMask
}

/** One drawing. `id` is the node it is kept under. */
export type Step = { id: string } & (
  | { kind: 'photo' }
  /** Nothing: what an input of a merge that is faded or masked lies on when no other is under it. */
  | { kind: 'empty' }
  | { kind: 'image'; picture: string; fit: 'cover' | 'contain'; x: number; y: number; size: number }
  /** The photo, or the picture of `from`, with adjustments. */
  | ({ kind: 'adjust'; from?: Step } & Developing)
  /**
   * A recipe drawn over the photo, or over the picture of `from`. After `sealed`, a text laid
   * over the effects, no effect can join it.
   */
  | { kind: 'look'; recipe: Recipe; from?: Step; sealed?: boolean }
  | { kind: 'blend'; base: Step; over: readonly Over[]; seed: number }
  /** Effects, then texts, over a drawn picture. */
  | { kind: 'finish'; from: Step; post: readonly PostStep[]; texts: readonly Text[]; seed: number }
)

/** A node that draws nothing, and why. */
export interface Need {
  field: string
  problem: string
}

export interface Plan {
  out: Step
  seconds: number
  /** The nodes on the way to the output that are left out of the picture. */
  left: readonly Need[]
  /**
   * Refused where it would hold too much memory. Said of a graph; a recipe of version 1 or 2 is
   * drawn at every size.
   */
  limited?: boolean
}

/** Checks a recipe of version 1 and fills it in. */
type Read = (input: unknown) => Recipe

/** The photo before a style has drawn it. */
interface Source {
  source: string
  developed?: Developing & { id: string }
  texts: readonly { id: string; text: Text }[]
}

type Value = Source | Step

const isSource = (value: Value): value is Source => 'source' in value

/** A text that is part of the photo, which the effects always apply to. */
const inked = (text: Text): Text => ({ ...text, into: true, effects: true })
/** A text laid over a finished picture. */
const laid = (text: Text): Text => ({ ...text, into: false, effects: false })

const developedBy = (read: Read, registry: Registry): Developing => {
  const { adjust, faceDetail } = read({ version: 1, style: { id: registry.styles[0]!.id } })
  return { adjust, faceDetail }
}

/**
 * The steps that draw a graph's output. `has` tells which pictures were passed with the photo. A
 * graph whose output gives nothing is refused with what the first node in the way needs.
 */
export function compile(graph: Graph, registry: Registry, read: Read, has: (picture: string) => boolean = () => true): Plan {
  const seconds = loopOf(graph)
  const places = new Map(graph.nodes.map((node, i) => [node.id, i]))
  const nodeOf = (id: string) => graph.nodes[places.get(id)!]!
  const usual = developedBy(read, registry)
  const { output } = graph
  if (output === undefined) throw new RecipeError('output', 'names no node: choose the picture to draw')

  /** The wires that a rendering follows: of a switch, only the one that is on. */
  const followed = (node: GraphNode) =>
    node.type === 'switch' ? wiresOf(node).filter(({ field }) => field === `inputs[${node.on}]`) : wiresOf(node)
  const uses = new Map<string, number>()
  const count = (id: string) => {
    uses.set(id, (uses.get(id) ?? 0) + 1)
    if (uses.get(id) === 1) for (const { from } of followed(nodeOf(id))) count(from)
  }
  count(output)

  const left: Need[] = []
  const made = new Map<string, { value: Value | undefined; sole: boolean }>()
  /** The id of a step that joins another: a second taker of the other keeps the two apart. */
  const joined = (id: string, value: Step, sole: boolean) => (sole ? value.id : id)
  const drawn = new WeakMap<Source, Step>()

  /** A value as a picture: the photo as it is developed, with its texts laid over it. */
  function step(value: Value): Step {
    if (!isSource(value)) return value
    let found = drawn.get(value)
    if (!found) {
      const { developed, texts, source } = value
      found = developed ? { kind: 'adjust', ...developed } : { kind: 'photo', id: source }
      if (texts.length) found = { kind: 'finish', id: texts.at(-1)!.id, from: found, post: [], texts: texts.map(({ text }) => laid(text)), seed: 1 }
      drawn.set(value, found)
    }
    return found
  }

  const finished = (id: string, from: Step, post: readonly PostStep[], texts: readonly Text[]): Step => ({
    kind: 'finish',
    id,
    from,
    post,
    texts,
    seed: from.kind === 'blend' ? from.seed : 1,
  })

  const needs = (node: GraphNode, field: string, problem: string) => {
    left.push({ field: `nodes[${places.get(node.id)}].${field}`, problem })
    return undefined
  }

  /** What a node gives, and whether one wire alone leads on from it, so that the next may take over its name. */
  function at(id: string): { value: Value | undefined; sole: boolean } {
    let found = made.get(id)
    if (!found) {
      const node = nodeOf(id)
      const sole = uses.get(id)! < 2
      const through =
        node.type === 'switch' || node.type === 'preview' || node.type === 'export' || node.type === 'merge' || (node.type === 'effect' && node.off)
      const value = valueOf(node)
      found = { value: value?.value, sole: sole && (!through || value?.sole !== false) }
      made.set(id, found)
    }
    return found
  }

  const wired = (node: GraphNode, field: string, from: string | null | undefined) => {
    if (!from) return needs(node, field, 'needs a picture: wire one into it')
    const { value, sole } = at(from)
    return value && { value, sole }
  }

  function valueOf(node: GraphNode): { value: Value; sole?: boolean } | undefined {
    const { id, type } = node
    switch (type) {
      case 'photo':
        return { value: { source: id, texts: [] } }
      case 'image': {
        const { picture, fit, x, y, size } = node
        if (picture === undefined) return needs(node, 'picture', 'needs a picture: choose one')
        if (!has(picture)) return needs(node, 'picture', `needs the picture ${JSON.stringify(picture)}, which was not given`)
        return { value: { kind: 'image', id, picture, fit, x, y, size } }
      }
      case 'switch':
        return wired(node, `inputs[${node.on}]`, node.inputs[node.on])
      case 'preview':
      case 'export':
        return wired(node, 'input', node.input)
      case 'merge':
        return merged(node)
      case 'adjust':
      case 'style':
      case 'effect':
      case 'text': {
        const given = wired(node, 'input', node.input)
        if (!given) return
        if (node.type === 'adjust') return { value: adjusted(node, given.value) }
        if (node.type === 'style') return { value: styled(node, given.value) }
        if (node.type === 'text') return { value: lettered(node, given.value, given.sole) }
        if (node.off) return given
        return { value: affected(node, given.value, given.sole) }
      }
      default:
        return needs(node, 'type', `a ${type} node gives no picture`)
    }
  }

  function adjusted({ id, adjust, faceDetail }: NodeOf<'adjust'>, value: Value): Value {
    if (isSource(value) && !value.developed && !value.texts.length) return { ...value, developed: { id, adjust, faceDetail } }
    return { kind: 'adjust', id, adjust, faceDetail, from: step(value) }
  }

  function styled({ id, type: _, input: __, motion, seconds: ___, ...settings }: NodeOf<'style'>, value: Value): Step {
    const source = isSource(value) ? value : undefined
    const from = source ? undefined : step(value)
    const recipe = read({
      version: 1,
      ...settings,
      // A drawn picture is read as it is: only the adjust nodes wired before it change it.
      ...(from ? { adjust: { auto: false } } : source!.developed && { adjust: source!.developed.adjust, faceDetail: source!.developed.faceDetail }),
      ...(source?.texts.length && { texts: source.texts.map(({ text }) => inked(text)) }),
      motion: { seconds, effects: motion ?? [] },
    })
    return { kind: 'look', id, recipe, ...(from && { from }) }
  }

  function lettered({ id, text }: NodeOf<'text'>, value: Value, sole: boolean): Value {
    if (isSource(value) && value.texts.length < maxTexts) return { ...value, texts: [...value.texts, { id, text }] }
    if (!isSource(value) && value.kind === 'look' && (value.recipe.texts?.length ?? 0) < maxTexts) {
      // Behind the style itself, the text says whether it is part of the photo and takes the effects.
      const behind = !value.recipe.post.length
      const texts = [...(value.recipe.texts ?? []), behind ? text : laid(text)]
      return { ...value, id: joined(id, value, sole), recipe: read({ ...value.recipe, texts }), ...(!behind && { sealed: true }) }
    }
    if (!isSource(value) && value.kind === 'finish' && value.texts.length < maxTexts) {
      return { ...value, id: joined(id, value, sole), texts: [...value.texts, laid(text)] }
    }
    return finished(id, step(value), [], [laid(text)])
  }

  function affected({ id, effect, scope, params }: NodeOf<'effect'>, value: Value, sole: boolean): Step {
    const added: PostStep = { id: effect, scope, params }
    const place = (of: string) => registry.post.findIndex((each) => each.id === of)
    /** Whether the fixed order of one rendering is the order of the wires. */
    const follows = (post: readonly PostStep[]) => !post.length || place(effect) > place(post.at(-1)!.id)
    if (!isSource(value) && value.kind === 'look' && !value.sealed && follows(value.recipe.post)) {
      return { ...value, id: joined(id, value, sole), recipe: read({ ...value.recipe, post: [...value.recipe.post, added] }) }
    }
    if (!isSource(value) && value.kind === 'finish' && !value.texts.length && follows(value.post)) {
      return { ...value, id: joined(id, value, sole), post: [...value.post, added] }
    }
    return finished(id, step(value), [added], [])
  }

  function merged(node: NodeOf<'merge'>): { value: Value; sole?: boolean } | undefined {
    const given = node.inputs.flatMap((input, i) => {
      if (!input.from) return []
      const { value, sole } = at(input.from)
      return value ? [{ input, value, sole, i }] : []
    })
    const [first, ...others] = given
    if (!first) return needs(node, 'inputs', 'need a picture: wire one into them')
    const faded = first.input.opacity < 1 || first.input.mask !== undefined
    // One picture as it is goes on as it is.
    if (!others.length && !faded) return first
    // An input lies on those before it; the first on nothing, where its blend says nothing.
    const over = (faded ? given : others).map(({ input, value }, i): Over => {
      const { opacity, mask } = input
      const blend = faded && i === 0 ? 'normal' : input.blend
      return { step: step(value), blend, opacity, ...(mask !== undefined && { mask: masked(mask) }) }
    })
    const base: Step = faded ? { kind: 'empty', id: node.id } : step(first.value)
    return { value: { kind: 'blend', id: node.id, base, over, seed: node.seed } }
  }

  function masked(id: string): StepMask {
    const node = nodeOf(id) as NodeOf<'mask'>
    const { id: _, type: __, input, ...settings } = node
    const value = input === undefined ? undefined : at(input).value
    // Only light and dark areas are of a picture; the other masks are the same whatever is wired.
    const reads = settings.source === 'light' || settings.source === 'dark' ? value : undefined
    const developing = !reads || !isSource(reads) || reads.texts.length ? usual : (reads.developed ?? usual)
    const from = reads && (!isSource(reads) || reads.texts.length) ? step(reads) : undefined
    return { settings, adjust: developing.adjust, faceDetail: developing.faceDetail, ...(from && { from }) }
  }

  const { value } = at(output)
  if (value === undefined) {
    const [first] = left
    throw new RecipeError(first!.field, first!.problem)
  }
  return { out: step(value), seconds, left, limited: true }
}

/** The steps that draw a merged recipe. */
export function planOfMerged(picture: MergedRecipe): Plan {
  const { adjust, faceDetail } = picture
  const steps = new Map<string, Step>()
  for (const node of picture.nodes) {
    if (node.type === 'look') {
      steps.set(node.id, { kind: 'look', id: node.id, recipe: sideRecipe(picture, node) })
      continue
    }
    const [base, second] = node.inputs.map((input) => steps.get(input)!)
    const over = {
      step: second!,
      blend: node.blend,
      opacity: node.opacity,
      ...(node.mask && { mask: { settings: node.mask, adjust, faceDetail } }),
    }
    const blend: Step = { kind: 'blend', id: node.id, base: base!, over: [over], seed: node.seed }
    steps.set(node.id, node.post.length ? { kind: 'finish', id: node.id, from: blend, post: node.post, texts: [], seed: node.seed } : blend)
  }
  return { out: steps.get(picture.nodes.at(-1)!.id)!, seconds: secondsIn(picture), left: [] }
}

/** The steps that a step takes its picture from. */
export const inputsOf = (step: Step): Step[] => {
  if (step.kind === 'blend') return [step.base, ...step.over.flatMap(({ step, mask }) => (mask?.from ? [step, mask.from] : [step]))]
  return 'from' in step && step.from ? [step.from] : []
}

/** Every step of a picture, each once, the inputs of a step before it. */
export function stepsOf(out: Step): Step[] {
  const seen = new Set<Step>()
  const add = (step: Step) => {
    if (seen.has(step)) return
    inputsOf(step).forEach(add)
    seen.add(step)
  }
  add(out)
  return [...seen]
}

/** The recipes of the styles in a picture, from the first that is drawn to the last. */
export const looksOf = (out: Step): Recipe[] => stepsOf(out).flatMap((step) => (step.kind === 'look' ? [step.recipe] : []))

/**
 * The recipe of version 1 or 2 that draws the same as a plan, when there is one: one style on the
 * photo, or merges of such styles, which share how the photo is developed. `order` lists node ids,
 * and the nodes of a merged recipe keep their order.
 */
export function recipeOfPlan(
  { out, seconds }: Plan,
  registry: Registry,
  read: Read,
  order: readonly string[] = [],
): Recipe | MergedRecipe | undefined {
  if (out.kind === 'look') return out.from ? undefined : out.recipe

  const nodes: { id: string; type: 'look' | 'merge'; inputs?: readonly string[] }[] = []
  const written = new Map<Step, string>()
  const masks: StepMask[] = []
  let shared: Developing | undefined
  const taken = new Set(stepsOf(out).map(({ id }) => id))
  let made = 0
  const fresh = () => {
    let id: string
    do id = `merge-${++made}`
    while (taken.has(id))
    return id
  }
  const developing = ({ adjust, faceDetail }: Developing) => JSON.stringify([adjust, faceDetail])

  /** Writes the node of a step and those under it, and gives its id; none where a step cannot be said. */
  function write(step: Step): string | undefined {
    const before = written.get(step)
    if (before !== undefined) return before
    let id: string
    if (step.kind === 'look') {
      if (step.from) return
      const { version: _, adjust, faceDetail, motion, ...fields } = step.recipe
      if (shared && developing(shared) !== developing({ adjust, faceDetail })) return
      shared = { adjust, faceDetail }
      id = step.id
      // The loop's length stands beside the nodes.
      const moved = motion?.effects.length ? { motion: { effects: motion.effects } } : {}
      nodes.push({ id, type: 'look', ...fields, ...moved })
    } else {
      const post = step.kind === 'finish' && !step.texts.length ? step.post : undefined
      const blend = step.kind === 'blend' ? step : post && step.kind === 'finish' && step.from.kind === 'blend' ? step.from : undefined
      if (!blend) return
      let below = write(blend.base)
      for (const [i, over] of blend.over.entries()) {
        const second = write(over.step)
        if (below === undefined || second === undefined || over.mask?.from) return
        const last = i === blend.over.length - 1
        const merge: MergeNode = {
          id: last ? blend.id : fresh(),
          type: 'merge',
          inputs: [below, second],
          blend: over.blend,
          opacity: over.opacity,
          ...(over.mask && { mask: over.mask.settings }),
          post: last ? (post ?? []) : [],
          seed: blend.seed,
        }
        if (over.mask && (over.mask.settings.source === 'light' || over.mask.settings.source === 'dark')) masks.push(over.mask)
        nodes.push(merge)
        below = merge.id
      }
      id = below!
    }
    written.set(step, id)
    return id
  }

  if (write(out) === undefined || !shared || masks.some((mask) => developing(mask) !== developing(shared!))) return
  if (nodes.some(({ id }) => id.length > longestId)) return
  const places = new Map(order.map((id, i) => [id, i]))
  const listed = [...nodes].sort((a, b) => (places.get(a.id) ?? order.length) - (places.get(b.id) ?? order.length))
  const before = new Set<string>()
  const forward = listed.every((node) => {
    const ready = !node.inputs || node.inputs.every((input) => before.has(input))
    before.add(node.id)
    return ready
  })
  try {
    return parseMerged({ version: 2, ...shared, seconds, nodes: forward ? listed : nodes }, registry, read)
  } catch (error) {
    // More looks or merges than a recipe holds, or one picture merged with itself.
    if (error instanceof RecipeError) return
    throw error
  }
}

/** The recipe of version 1 or 2 that draws a graph's output, when one does. */
export function recipeOf(graph: Graph, registry: Registry, read: Read, has?: (picture: string) => boolean): Recipe | MergedRecipe | undefined {
  return recipeOfPlan(compile(graph, registry, read, has), registry, read, graph.nodes.map(({ id }) => id))
}

/** Whether a picture of its own is part of what a step draws, beside the photo. */
export function holdsImage(out: Step): boolean {
  const seen = new Set<Step>()
  const holds = (step: Step): boolean => {
    if (step.kind === 'image') return true
    if (seen.has(step)) return false
    seen.add(step)
    // What a mask reads says where an input shows, and puts nothing of its own there.
    const inputs = step.kind === 'blend' ? [step.base, ...step.over.map((over) => over.step)] : inputsOf(step)
    return inputs.some(holds)
  }
  return holds(out)
}

/** Bytes that the drawings of a graph's rendering may take up together. */
export const memoryBudget = 1536 * 1024 * 1024
/** Longest edge of a drawn picture as a style or an adjustment reads it. */
export const readSize = 2048
