/**
 * A picture wired out of nodes. It is version 3 of the recipe format: every tool is a node of its
 * own, each takes finished pictures and gives one, in any order, and `output` names the node that
 * is the picture. What versions 1 and 2 can say is written as those; see `recipeOf` in plan.ts.
 *
 * A node may stand with nothing wired to it: the format holds a graph as it is being built. What a
 * rendering needs of it is told when it is drawn.
 */
import type { Params, Registry } from './effect'
import { identifier, parseMask, type MergeMask } from './merge'
import { loopSeconds } from './motion'
import { blends, choice, number, object, or, postSteps, RecipeError, type Blend, type Fields, type MotionStep, type Recipe, type Scope, type Text } from './recipe'

export const mostNodes = 300
/** Style nodes, each of which draws the whole picture it takes. */
export const mostStyles = 8
/** Inputs of one merge. */
export const mostInputs = 8

/** What flows along a wire. A wire joins an output to an input of the same type. */
export type PortType = 'picture' | 'mask'

/** The settings of a style node: a recipe's without what has nodes of its own. */
export type StyleFields = Omit<Recipe, 'version' | 'adjust' | 'faceDetail' | 'post' | 'texts' | 'motion'> & {
  /** Motion effects over the style's marks. */
  motion?: readonly MotionStep[]
  /** The length of the loop its picture moves in, where that is not the graph's. */
  seconds?: number
}

export interface MergeInput {
  from?: string
  /** How this input is laid over the ones before it. The first has nothing to mix with. */
  blend: Blend
  opacity: number
  /** A mask node: where this input shows. */
  mask?: string
}

/** Inputs of a switch or a comparison, null where nothing is wired. */
export type Pair = readonly [string | null, string | null]

type Wired = { input?: string }

export type GraphNode = { id: string } & (
  | { type: 'photo' }
  /**
   * A picture of the user's, or a saved result, passed along with the photo under this name. `x`
   * and `y` are its centre as shares of the frame, `size` its scale over the fitted size.
   */
  | { type: 'image'; picture?: string; fit: 'cover' | 'contain'; x: number; y: number; size: number }
  | (Wired & { type: 'text'; text: Text })
  | (Wired & { type: 'adjust'; adjust: Params; faceDetail: number })
  | (Wired & { type: 'style' } & StyleFields)
  /** One that is switched off passes its picture on, and keeps its settings. */
  | (Wired & { type: 'effect'; effect: string; scope: Scope; params: Params; off?: true })
  | { type: 'merge'; inputs: readonly MergeInput[]; seed: number }
  /** `input` is the picture whose light and dark areas are taken, the photo without one. */
  | (Wired & { type: 'mask' } & MergeMask)
  | { type: 'switch'; inputs: Pair; on: 0 | 1 }
  | { type: 'compare'; inputs: Pair; at: number }
  | (Wired & { type: 'preview' | 'export'; name?: string })
)

export type NodeType = GraphNode['type']
export type NodeOf<T extends NodeType> = Extract<GraphNode, { type: T }>

export interface Graph {
  version: 3
  /** The loop's length, which every node moves in. Left out at its default. */
  seconds?: number
  nodes: readonly GraphNode[]
  /** The node whose picture is drawn. */
  output?: string
}

export const isGraph = (input: unknown): input is Graph => (input as { version?: unknown } | null | undefined)?.version === 3

/**
 * The length of the loop that the output's picture moves in: that of the first style on the way
 * back from it, through the first inputs first, or the graph's own.
 */
export function loopOf({ nodes, output, seconds = loopSeconds.default }: Graph): number {
  const byId = new Map(nodes.map((node) => [node.id, node]))
  const seen = new Set<string>()
  const find = (id: string | undefined): NodeOf<'style'> | undefined => {
    const node = id === undefined || seen.has(id) ? undefined : byId.get(id)
    if (!node) return
    seen.add(node.id)
    if (node.type === 'style') return node
    const wires = node.type === 'switch' ? [node.inputs[node.on] ?? undefined] : wiresOf(node).flatMap((wire) => (wire.type === 'picture' ? [wire.from] : []))
    for (const from of wires) {
      const found = find(from)
      if (found) return found
    }
  }
  return find(output)?.seconds ?? seconds
}

/** What each type gives. The others are ends of a graph: nothing can be wired from them. */
const outputs: Partial<Record<NodeType, PortType>> = {
  photo: 'picture',
  image: 'picture',
  text: 'picture',
  adjust: 'picture',
  style: 'picture',
  effect: 'picture',
  merge: 'picture',
  switch: 'picture',
  mask: 'mask',
}

export const outputOf = (type: NodeType): PortType | undefined => outputs[type]

export interface Wire {
  /** The field of the node that names the other end. */
  field: string
  from: string
  type: PortType
}

/** The wires into a node. */
export function wiresOf(node: GraphNode): Wire[] {
  const wire = (field: string, from: string | null | undefined, type: PortType = 'picture'): Wire[] =>
    from ? [{ field, from, type }] : []
  if (node.type === 'merge') {
    return node.inputs.flatMap((each, i) => [...wire(`inputs[${i}].from`, each.from), ...wire(`inputs[${i}].mask`, each.mask, 'mask')])
  }
  if (node.type === 'switch' || node.type === 'compare') return node.inputs.flatMap((from, i) => wire(`inputs[${i}]`, from))
  return node.type === 'photo' || node.type === 'image' ? [] : wire('input', node.input)
}

/** Runs a check of one node's fields, and names the node in what it refuses. */
function within<T>(field: string, check: () => T): T {
  try {
    return check()
  } catch (error) {
    if (!(error instanceof RecipeError)) throw error
    // A node has one text, where a recipe has a list of them.
    throw new RecipeError(`${field}.${error.field.replace('texts[0]', 'text')}`, error.message.slice(error.field.length + 2))
  }
}

const wired = (value: unknown, field: string): Wired => (value === undefined ? {} : { input: identifier(value, `${field}.input`) })

function pair(value: unknown, field: string): Pair {
  const list = or(value, [null, null])
  if (!Array.isArray(list) || list.length !== 2) throw new RecipeError(field, 'must be a list of two, each a node or null')
  const [first, second] = Array.from(list, (each: unknown, i) => (each === null ? null : identifier(each, `${field}[${i}]`)))
  return [first!, second!]
}

function mergeInputs(value: unknown, field: string): MergeInput[] {
  const list = or(value, [])
  if (!Array.isArray(list) || list.length > mostInputs) throw new RecipeError(field, `must be a list of at most ${mostInputs} inputs`)
  return Array.from(list, (each: unknown, i): MergeInput => {
    const at = `${field}[${i}]`
    const given = object(each, at, ['from', 'blend', 'opacity', 'mask'])
    return {
      ...(given.from !== undefined && { from: identifier(given.from, `${at}.from`) }),
      blend: choice(or(given.blend, 'normal'), `${at}.blend`, blends),
      opacity: number(or(given.opacity, 1), `${at}.opacity`, 0, 1),
      ...(given.mask !== undefined && { mask: identifier(given.mask, `${at}.mask`) }),
    }
  })
}

const imageKeys = ['picture', 'fit', 'x', 'y', 'size']
/** The fields of a recipe that have nodes of their own. */
const elsewhere = { adjust: 'an adjust node', faceDetail: 'an adjust node', post: 'an effect node each', texts: 'a text node each', version: 'the graph' }

function parseNode(node: Fields, field: string, registry: Registry, read: (input: unknown) => Recipe): GraphNode {
  const id = identifier(node.id, `${field}.id`)
  const { id: _, type: __, input, ...fields } = node
  const type = node.type as NodeType
  const style = { version: 1, style: { id: registry.styles[0]!.id } }
  /** Refuses any field that the type does not have. */
  const only = (...keys: string[]) => object(node, field, ['id', 'type', ...keys])
  switch (type) {
    case 'photo':
      only()
      return { id, type }
    case 'image': {
      const given = only(...imageKeys)
      return {
        id,
        type,
        ...(given.picture !== undefined && { picture: identifier(given.picture, `${field}.picture`) }),
        fit: choice(or(given.fit, 'cover'), `${field}.fit`, ['cover', 'contain']),
        x: number(or(given.x, 0.5), `${field}.x`, -1, 2),
        y: number(or(given.y, 0.5), `${field}.y`, -1, 2),
        size: number(or(given.size, 1), `${field}.size`, 0.05, 4),
      }
    }
    case 'text': {
      only('input', 'text')
      if (node.text === undefined) throw new RecipeError(`${field}.text`, 'is missing')
      const parsed = within(field, () => read({ ...style, texts: [node.text] }))
      return { id, type, ...wired(input, field), text: parsed.texts![0]! }
    }
    case 'adjust': {
      only('input', 'adjust', 'faceDetail')
      const { adjust, faceDetail } = within(field, () => read({ ...style, adjust: node.adjust, faceDetail: node.faceDetail }))
      return { id, type, ...wired(input, field), adjust, faceDetail }
    }
    case 'style': {
      for (const [key, holder] of Object.entries(elsewhere)) {
        if (key in fields) throw new RecipeError(`${field}.${key}`, `belongs to ${holder}`)
      }
      const { motion, seconds, ...look } = fields
      const loop = seconds === undefined ? {} : { seconds: number(seconds, `${field}.seconds`, loopSeconds.min, loopSeconds.max, true) }
      const parsed = within(field, () => read({ ...look, version: 1, ...(motion !== undefined && { motion: { effects: motion } }) }))
      const { version: ___, adjust: ____, faceDetail: _____, post: ______, motion: moved, ...settings } = parsed
      return { id, type, ...wired(input, field), ...settings, ...(moved?.effects.length && { motion: moved.effects }), ...loop }
    }
    case 'effect': {
      const given = only('input', 'effect', 'scope', 'params', 'off')
      if (given.off !== undefined && typeof given.off !== 'boolean') throw new RecipeError(`${field}.off`, 'must be true or false')
      const step = { id: given.effect, ...(given.scope !== undefined && { scope: given.scope }), ...(given.params !== undefined && { params: given.params }) }
      let parsed
      try {
        parsed = postSteps([step], registry)[0]!
      } catch (error) {
        if (!(error instanceof RecipeError)) throw error
        // The step's `id` is the node's `effect`.
        const name = error.field.replace(/^post\[0\]\./, '').replace(/^id$/, 'effect')
        throw new RecipeError(`${field}.${name}`, error.message.slice(error.field.length + 2))
      }
      return { id, type, ...wired(input, field), effect: parsed.id, scope: parsed.scope, params: parsed.params, ...(given.off === true && { off: true }) }
    }
    case 'merge': {
      const given = only('inputs', 'seed')
      return {
        id,
        type,
        inputs: mergeInputs(given.inputs, `${field}.inputs`),
        seed: number(or(given.seed, 1), `${field}.seed`, 0, 0xffffffff, true),
      }
    }
    case 'mask': {
      const mask = within(field, () => parseMask(fields, 'mask'))
      return { id, type, ...wired(input, field), ...mask }
    }
    case 'switch': {
      const given = only('inputs', 'on')
      return { id, type, inputs: pair(given.inputs, `${field}.inputs`), on: number(or(given.on, 0), `${field}.on`, 0, 1, true) as 0 | 1 }
    }
    case 'compare': {
      const given = only('inputs', 'at')
      return { id, type, inputs: pair(given.inputs, `${field}.inputs`), at: number(or(given.at, 0.5), `${field}.at`, 0, 1) }
    }
    case 'preview':
    case 'export': {
      const given = only('input', 'name')
      return {
        id,
        type,
        ...wired(input, field),
        ...(given.name !== undefined && { name: identifier(given.name, `${field}.name`) }),
      }
    }
    default:
      throw new RecipeError(`${field}.type`, `unknown node type ${JSON.stringify(type)}`)
  }
}

/** Refuses a wire to no node, one that joins two types, and a loop. */
function checkWires(nodes: readonly GraphNode[]): void {
  const places = new Map(nodes.map((node, i) => [node.id, i]))
  /** 1 while a node's own inputs are followed, 2 once none of them leads back. */
  const seen = new Map<string, 1 | 2>()
  const follow = (i: number) => {
    const node = nodes[i]!
    seen.set(node.id, 1)
    for (const { field, from, type } of wiresOf(node)) {
      const at = `nodes[${i}].${field}`
      const other = places.get(from)
      if (other === undefined) throw new RecipeError(at, `there is no node ${JSON.stringify(from)}`)
      const given = outputOf(nodes[other]!.type)
      if (given !== type) {
        const what = given ? `gives a ${given}` : 'gives nothing to wire'
        throw new RecipeError(at, `needs a ${type}, and ${JSON.stringify(from)} is a ${nodes[other]!.type} node, which ${what}`)
      }
      if (seen.get(from) === 1) throw new RecipeError(at, 'makes a loop')
      if (!seen.has(from)) follow(other)
    }
    seen.set(node.id, 2)
  }
  nodes.forEach((node, i) => {
    if (!seen.has(node.id)) follow(i)
  })
}

/**
 * Checks a graph from outside and fills in what its nodes leave out. `read` checks a recipe of
 * version 1, whose fields the nodes share.
 */
export function parseGraph(input: unknown, registry: Registry, read: (input: unknown) => Recipe): Graph {
  const graph = object(input, 'recipe', ['version', 'seconds', 'nodes', 'output'])
  if (graph.version !== 3) throw new RecipeError('version', 'must be 3')
  const seconds = number(or(graph.seconds, loopSeconds.default), 'seconds', loopSeconds.min, loopSeconds.max, true)
  const list = graph.nodes
  if (!Array.isArray(list)) throw new RecipeError('nodes', 'must be a list of nodes')
  if (list.length > mostNodes) throw new RecipeError('nodes', `hold ${list.length} nodes, and a graph takes ${mostNodes} at most`)
  const ids = new Set<string>()
  let styles = 0
  const nodes = Array.from(list, (each: unknown, i) => {
    const field = `nodes[${i}]`
    if (typeof each !== 'object' || each === null || Array.isArray(each)) throw new RecipeError(field, 'must be an object')
    const node = parseNode(each as Fields, field, registry, read)
    if (ids.has(node.id)) throw new RecipeError(`${field}.id`, `${JSON.stringify(node.id)} is already taken`)
    ids.add(node.id)
    if (node.type === 'style' && ++styles > mostStyles) {
      throw new RecipeError(`${field}.type`, `is one style too many: a graph takes ${mostStyles} at most`)
    }
    return node
  })
  checkWires(nodes)
  let output: string | undefined
  if (graph.output !== undefined) {
    output = identifier(graph.output, 'output')
    const node = nodes.find((each) => each.id === output)
    if (!node) throw new RecipeError('output', `there is no node ${JSON.stringify(output)}`)
    if (node.type === 'mask' || node.type === 'compare') {
      throw new RecipeError('output', `a ${node.type} node is not a picture to draw`)
    }
  }
  return {
    version: 3,
    ...(seconds !== loopSeconds.default && { seconds }),
    nodes,
    ...(output !== undefined && { output }),
  }
}
