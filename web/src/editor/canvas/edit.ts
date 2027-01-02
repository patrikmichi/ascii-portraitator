/**
 * Changes made to a graph by hand. Each takes a graph and gives a new one, or the same one where
 * there is nothing to change, so that one change is one step of the history. A node may stand
 * with nothing wired to it.
 */
import { parseGraph } from '../../effects'
import { longestId, mostInputs, mostNodes, mostStyles, outputOf, type Graph, type GraphNode, type MergeInput, type NodeOf, type NodeType, type PortType } from '../../engine'

/** A place of a node that a wire can go into. */
export interface Port {
  /** `input`, `inputs.N` for a numbered input, `mask.N` for the mask of a merge's input. */
  id: string
  type: PortType
  from: string | undefined
}

/** A wire into the node `to`, at its port. */
export interface Wire {
  from: string
  to: string
  port: string
}

/** The ports of a node. A merge has two inputs at first, and one free input more as they are taken. */
export function portsOf(node: GraphNode): Port[] {
  const picture = (id: string, from: string | null | undefined): Port => ({ id, type: 'picture', from: from ?? undefined })
  if (node.type === 'photo' || node.type === 'image') return []
  if (node.type === 'switch' || node.type === 'compare') return node.inputs.map((from, i) => picture(`inputs.${i}`, from))
  if (node.type !== 'merge') return [picture('input', node.input)]
  const used = node.inputs.reduce((most, input, i) => (input.from || input.mask ? i + 1 : most), 0)
  const count = Math.min(mostInputs, Math.max(2, used + 1))
  return Array.from({ length: count }, (_, i) => [
    picture(`inputs.${i}`, node.inputs[i]?.from),
    { id: `mask.${i}`, type: 'mask' as const, from: node.inputs[i]?.mask },
  ]).flat()
}

export const wiresInto = (graph: Graph): Wire[] =>
  graph.nodes.flatMap((node) => portsOf(node).flatMap(({ id, from }) => (from ? [{ from, to: node.id, port: id }] : [])))

const nodeOf = (graph: Graph, id: string): GraphNode | undefined => graph.nodes.find((node) => node.id === id)

/** Whether `to` is `from` or takes its picture from it, through any number of nodes. */
function feeds(graph: Graph, from: string, to: string): boolean {
  const seen = new Set<string>()
  const reaches = (id: string): boolean => {
    if (id === from) return true
    if (seen.has(id)) return false
    seen.add(id)
    const node = nodeOf(graph, id)
    return node !== undefined && portsOf(node).some((port) => port.from !== undefined && reaches(port.from))
  }
  return reaches(to)
}

/** Why a wire cannot be, or nothing where it can. */
export function refusal(graph: Graph, { from, to, port }: Wire): string | undefined {
  const source = nodeOf(graph, from)
  const target = nodeOf(graph, to)
  const into = target && portsOf(target).find((each) => each.id === port)
  if (!source || !into) return 'There is nothing to wire there.'
  const given = outputOf(source.type)
  if (!given) return 'Nothing can be wired from this node.'
  if (given !== into.type) return `This input needs a ${into.type}, and this node gives a ${given}.`
  if (feeds(graph, to, from)) return 'This would make a loop.'
}

const withNodes = (graph: Graph, nodes: readonly GraphNode[]): Graph => ({ ...graph, nodes })

/** What the second picture of an added merge starts with, so that both of its pictures show. */
export const halfOpacity = 0.5

/** The node with a port wired to `from`, or with nothing wired to it. */
function wired(node: GraphNode, port: string, from: string | undefined): GraphNode {
  if (node.type === 'photo' || node.type === 'image') return node
  if (node.type === 'switch' || node.type === 'compare') {
    const at = Number(port.split('.')[1])
    return { ...node, inputs: [at === 0 ? (from ?? null) : node.inputs[0], at === 1 ? (from ?? null) : node.inputs[1]] }
  }
  if (node.type === 'merge') {
    const [kind, place] = port.split('.') as ['inputs' | 'mask', string]
    const at = Number(place)
    const inputs: MergeInput[] = Array.from({ length: Math.max(node.inputs.length, at + 1) }, (_, i) => node.inputs[i] ?? { blend: 'normal', opacity: 1 })
    const key = kind === 'mask' ? 'mask' : 'from'
    const { [key]: _, ...rest } = inputs[at]!
    inputs[at] = from === undefined ? rest : { ...rest, [key]: from }
    // Inputs at the end that hold nothing and say nothing are left out.
    while (inputs.length && isBlank(inputs.at(-1)!)) inputs.pop()
    return { ...node, inputs }
  }
  const { input: _, ...rest } = node
  return (from === undefined ? rest : { ...rest, input: from }) as GraphNode
}

const isBlank = ({ from, mask, blend, opacity }: MergeInput) => !from && !mask && blend === 'normal' && opacity === 1

/** With the wire in place, whatever led into the port before; as it was where the wire is refused. */
export function connect(graph: Graph, wire: Wire): Graph {
  if (refusal(graph, wire)) return graph
  return withNodes(graph, graph.nodes.map((node) => (node.id === wire.to ? wired(node, wire.port, wire.from) : node)))
}

/**
 * A wire that a person makes. A first mask over the second picture of a merge says where that one
 * shows, so one still at half no longer has to be half to be seen. Copies and looks keep theirs.
 */
export function connectByHand(graph: Graph, wire: Wire): Graph {
  const next = connect(graph, wire)
  const before = nodeOf(graph, wire.to)
  const node = nodeOf(next, wire.to)
  if (next === graph || wire.port !== 'mask.1' || before?.type !== 'merge' || node?.type !== 'merge') return next
  if (before.inputs[1]?.mask || node.inputs[1]!.opacity !== halfOpacity) return next
  return update<'merge'>(next, wire.to, { inputs: node.inputs.map((input, at) => (at === 1 ? { ...input, opacity: 1 } : input)) })
}

export const disconnect = (graph: Graph, { to, port }: Pick<Wire, 'to' | 'port'>): Graph =>
  withNodes(graph, graph.nodes.map((node) => (node.id === to ? wired(node, port, undefined) : node)))

/** A name that no node has, as long as a name may be at most. */
export function freeId(taken: ReadonlySet<string>, name: string): string {
  let id = name.slice(0, longestId)
  for (let i = 2; taken.has(id); i++) id = `${name.slice(0, longestId - `-${i}`.length)}-${i}`
  return id
}

export const idsOf = (graph: Graph): Set<string> => new Set(graph.nodes.map(({ id }) => id))

/** A new node's choices that have no default. */
export interface NodeChoice {
  style?: string
  effect?: string
}

/** A node as it is added, with nothing wired to it. */
export function freshNode(type: NodeType, id: string, { style = 'ascii', effect = 'grain' }: NodeChoice = {}): GraphNode {
  const given = {
    ...(type === 'style' && { style: { id: style } }),
    ...(type === 'effect' && { effect }),
    ...(type === 'text' && { text: { content: 'Text' } }),
    ...(type === 'mask' && { source: 'person' }),
  }
  return parseGraph({ version: 3, nodes: [{ id, type, ...given }] }).nodes[0]!
}

/** Why no node of a type can be added, or nothing where one can. */
export function full(graph: Graph, type: NodeType, count = 1): string | undefined {
  if (graph.nodes.length + count > mostNodes) return `A canvas holds ${mostNodes} nodes at most.`
  if (type === 'style' && graph.nodes.filter((node) => node.type === 'style').length + count > mostStyles) {
    return `A canvas holds ${mostStyles} styles at most.`
  }
}

/** With a new node, and its id; the graph as it was, and no id, where it holds no more. */
export function add(graph: Graph, type: NodeType, choice?: NodeChoice): { graph: Graph; id?: string } {
  if (full(graph, type)) return { graph }
  const id = freeId(idsOf(graph), type === 'effect' ? (choice?.effect ?? 'grain') : type)
  return { graph: withNodes(graph, [...graph.nodes, freshNode(type, id, choice)]), id }
}

/** Where a node's picture goes on from, which its takers get when it is deleted. */
function passed(node: GraphNode): string | undefined {
  if (node.type === 'mask' || node.type === 'compare') return
  if (node.type === 'switch') return node.inputs[node.on] ?? undefined
  return portsOf(node).find((port) => port.type === 'picture' && port.from)?.from
}

/**
 * Without these nodes. What took the picture of one in a chain takes the picture that went into
 * it, so that the chain stays whole.
 */
export function remove(graph: Graph, ids: readonly string[]): Graph {
  const gone = new Set(ids)
  if (!graph.nodes.some(({ id }) => gone.has(id))) return graph
  /** The node that stands for `from` once the gone ones are out. */
  const behind = (from: string): string | undefined => {
    if (!gone.has(from)) return from
    const next = passed(nodeOf(graph, from)!)
    return next === undefined ? undefined : behind(next)
  }
  const nodes = graph.nodes
    .filter(({ id }) => !gone.has(id))
    .map((node) =>
      portsOf(node).reduce((now, { id, type, from }) => {
        if (from === undefined || !gone.has(from)) return now
        return wired(now, id, type === 'picture' ? behind(from) : undefined)
      }, node),
    )
  const { output, ...rest } = graph
  const shown = output === undefined ? undefined : behind(output)
  return { ...rest, nodes, ...(shown !== undefined && { output: shown }) }
}

/** With the node `id` put on a wire: it takes what the wire brought, and gives it on. */
export function insert(graph: Graph, id: string, wire: Wire): Graph {
  const node = nodeOf(graph, id)
  const port = node && portsOf(node).find((each) => each.type === 'picture' && !each.from)
  if (!port) return graph
  const taken = connect(graph, { from: wire.from, to: id, port: port.id })
  return taken === graph ? graph : connect(taken, { from: id, to: wire.to, port: wire.port })
}

/** The nodes of these ids, with the wires among them, as they are copied. */
export function copy(graph: Graph, ids: readonly string[]): GraphNode[] {
  const chosen = new Set(ids)
  return graph.nodes
    .filter(({ id }) => chosen.has(id))
    .map((node) => portsOf(node).reduce((now, port) => (port.from && !chosen.has(port.from) ? wired(now, port.id, undefined) : now), node))
}

/** With copied nodes under new names, wired among themselves as they were; `ids` maps old to new. */
export function paste(graph: Graph, nodes: readonly GraphNode[]): { graph: Graph; ids: ReadonlyMap<string, string> } {
  const styles = nodes.filter((node) => node.type === 'style').length
  if (!nodes.length || full(graph, 'photo', nodes.length) || (styles && full(graph, 'style', styles))) return { graph, ids: new Map() }
  const taken = idsOf(graph)
  const ids = new Map<string, string>()
  for (const { id } of nodes) {
    const next = freeId(taken, id)
    ids.set(id, next)
    taken.add(next)
  }
  const renamed = nodes.map((node) =>
    portsOf(node).reduce((now, port) => (port.from ? wired(now, port.id, ids.get(port.from)) : now), { ...node, id: ids.get(node.id)! } as GraphNode),
  )
  return { graph: withNodes(graph, [...graph.nodes, ...renamed]), ids }
}

/** The node types that a wire dropped on empty canvas can lead into, by the type it brings. */
export function takers(type: PortType): NodeType[] {
  const all: NodeType[] = ['adjust', 'style', 'effect', 'text', 'merge', 'mask', 'switch', 'compare', 'preview', 'export']
  return all.filter((each) => portsOf(freshNode(each, 'node')).some((port) => port.type === type))
}

/** The node with other settings; its id, type and wires stay. */
export function update<T extends NodeType>(graph: Graph, id: string, settings: Partial<Omit<NodeOf<T>, 'id' | 'type'>>): Graph {
  return withNodes(graph, graph.nodes.map((node) => (node.id === id ? ({ ...node, ...settings } as GraphNode) : node)))
}

/** With the inputs `a` and `b` of a merge in each other's places, each with its settings. */
export function swapInputs(graph: Graph, id: string, a: number, b: number): Graph {
  const node = nodeOf(graph, id)
  if (node?.type !== 'merge' || a === b) return graph
  const count = Math.max(node.inputs.length, a + 1, b + 1)
  const inputs: MergeInput[] = Array.from({ length: count }, (_, i) => node.inputs[i] ?? { blend: 'normal', opacity: 1 })
  ;[inputs[a], inputs[b]] = [inputs[b]!, inputs[a]!]
  while (inputs.length && isBlank(inputs.at(-1)!)) inputs.pop()
  return update<'merge'>(graph, id, { inputs })
}

/** The first port of a node that takes this type and has nothing wired to it. */
export const freePort = (graph: Graph, id: string, type: PortType): Port | undefined => {
  const node = nodeOf(graph, id)
  return node && portsOf(node).find((port) => port.type === type && !port.from)
}

/**
 * With nodes that belong together, such as those of a look, added under new names. Their photo is
 * the one `source` names where that gives a picture, or the graph's own, or a new one. `entry` are
 * the ports that took the photo, and `end` is the node whose picture is the group's.
 */
export function addGroup(graph: Graph, group: Graph, source?: string): { graph: Graph; ids: string[]; entry: Omit<Wire, 'from'>[]; end: string } | undefined {
  const theirs = new Set(group.nodes.filter((node) => node.type === 'photo').map(({ id }) => id))
  const given = source === undefined ? undefined : nodeOf(graph, source)
  let base = graph
  let photo = (given && outputOf(given.type) === 'picture' ? given : graph.nodes.find((node) => node.type === 'photo'))?.id
  const added: string[] = []
  if (photo === undefined) {
    const made = add(base, 'photo')
    if (!made.id) return
    base = made.graph
    photo = made.id
    added.push(photo)
  }
  const rest = group.nodes.filter((node) => !theirs.has(node.id))
  const taken = idsOf(base)
  const ids = new Map<string, string>()
  for (const { id } of rest) {
    const next = freeId(taken, id)
    ids.set(id, next)
    taken.add(next)
  }
  if (full(base, 'photo', rest.length) || full(base, 'style', rest.filter((node) => node.type === 'style').length)) return
  /** The wires among the group, and from the photo into it. */
  const among: Wire[] = []
  const entry: Omit<Wire, 'from'>[] = []
  const nodes = rest.map((node) =>
    portsOf(node).reduce(
      (now, port) => {
        if (!port.from) return now
        const to = ids.get(node.id)!
        if (theirs.has(port.from)) entry.push({ to, port: port.id })
        among.push({ from: theirs.has(port.from) ? photo : ids.get(port.from)!, to, port: port.id })
        return wired(now, port.id, undefined)
      },
      { ...node, id: ids.get(node.id)! } as GraphNode,
    ),
  )
  return { graph: among.reduce(connect, withNodes(base, [...base.nodes, ...nodes])), ids: [...added, ...nodes.map(({ id }) => id)], entry, end: ids.get(group.output!)! }
}
