/**
 * The graph that draws each node's preview: the node and what leads into it, as the output. Its
 * key changes only when something of those changes, so that only that is drawn again.
 */
import { wiresOf, type Bitmap, type Graph, type GraphNode } from '../../engine'

const flat = (value: number): Bitmap => ({ width: 1, height: 1, data: new Uint8ClampedArray([value, value, value, 255]) })

/** A black and a white picture, through which a mask is seen. */
export const mattePictures: Readonly<Record<string, Bitmap>> = { __black: flat(0), __white: flat(255) }

/** A mask gives no picture: it is drawn as white laid through it over black. */
function matte(mask: string): GraphNode[] {
  const plain = (id: string): GraphNode => ({ id, type: 'image', picture: id, fit: 'cover', x: 0.5, y: 0.5, size: 1 })
  const input = { blend: 'normal' as const, opacity: 1 }
  return [plain('__black'), plain('__white'), { id: '__matte', type: 'merge', inputs: [{ ...input, from: '__black' }, { ...input, from: '__white', mask }], seed: 1 }]
}

export function jobGraph(graph: Graph, id: string): Graph {
  const nodes = new Map(graph.nodes.map((node) => [node.id, node]))
  const reached = new Set<string>()
  const reach = (each: string) => {
    if (reached.has(each) || !nodes.has(each)) return
    reached.add(each)
    for (const { from } of wiresOf(nodes.get(each)!)) reach(from)
  }
  reach(id)
  const own = graph.nodes.filter((node) => reached.has(node.id))
  const mask = nodes.get(id)?.type === 'mask'
  return {
    version: 3,
    ...(graph.seconds !== undefined && { seconds: graph.seconds }),
    nodes: mask ? [...own, ...matte(id)] : own,
    output: mask ? '__matte' : id,
  }
}

/** Two 32-bit hashes of a text, which name it shortly. */
function digest(text: string): string {
  let [a, b] = [0xdeadbeef, 0x41c6ce57]
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    a = Math.imul(a ^ code, 2654435761)
    b = Math.imul(b ^ code, 1597334677)
  }
  return `${(a >>> 0).toString(36)}.${(b >>> 0).toString(36)}`
}

/** A node is written once: changes make new objects and leave the others be. */
const written = new WeakMap<GraphNode, string>()

/** By node, a key of all that its picture is drawn from. */
export function keysOf(graph: Graph): Map<string, string> {
  const nodes = new Map(graph.nodes.map((node) => [node.id, node]))
  const keys = new Map<string, string>()
  const key = (id: string): string => {
    let found = keys.get(id)
    if (found !== undefined) return found
    const node = nodes.get(id)!
    let text = written.get(node)
    if (text === undefined) written.set(node, (text = JSON.stringify(node)))
    keys.set(id, '')
    found = digest([text, graph.seconds, ...wiresOf(node).map(({ from }) => key(from))].join())
    keys.set(id, found)
    return found
  }
  for (const { id } of graph.nodes) key(id)
  return keys
}
