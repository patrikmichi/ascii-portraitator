/** What each node still needs before it gives a picture, which it says on itself. */
import type { Graph, GraphNode } from '../../engine'
import { portsOf } from './edit'

/** By node, what it needs; a node that is not listed can be drawn. */
export function needsOf(
  graph: Graph,
  names: ReadonlyMap<string, string>,
  has: (picture: string) => boolean,
  unopened?: ReadonlySet<string>,
  opening?: ReadonlySet<string>,
): Map<string, string> {
  const nodes = new Map(graph.nodes.map((node) => [node.id, node]))
  const found = new Map<string, string | undefined>()

  function need(id: string): string | undefined {
    if (found.has(id)) return found.get(id)
    found.set(id, undefined)
    const result = of(nodes.get(id)!)
    found.set(id, result)
    return result
  }

  /** What stands in the way of the picture that a port takes. */
  function from(source: string | null | undefined, port: string): string | undefined {
    if (!source) return `Needs a picture: wire one into ${port}.`
    if (need(source) !== undefined) return `Waiting for ${names.get(source)}.`
  }

  function of(node: GraphNode): string | undefined {
    switch (node.type) {
      case 'photo':
        return
      case 'image':
        if (node.picture === undefined) return 'Needs a picture: choose one.'
        if (opening?.has(node.picture)) return 'Opening its picture…'
        if (unopened?.has(node.picture)) return 'Its picture could not be opened: choose it again.'
        return has(node.picture) ? undefined : 'Its picture is not here: choose it again.'
      case 'switch':
        return from(node.inputs[node.on], node.on === 0 ? 'First' : 'Second')
      case 'compare':
        return from(node.inputs[0], 'Left') ?? from(node.inputs[1], 'Right')
      case 'merge': {
        const inputs = portsOf(node).flatMap((port) => (port.type === 'picture' && port.from ? [port.from] : []))
        if (!inputs.length) return 'Needs a picture: wire one into an input.'
        return inputs.some((each) => need(each) === undefined) ? undefined : `Waiting for ${names.get(inputs[0]!)}.`
      }
      case 'mask':
        // Without a picture of its own it reads the photo.
        return
      default:
        return from(node.input, 'its input')
    }
  }

  const needs = new Map<string, string>()
  for (const { id } of graph.nodes) {
    const each = need(id)
    if (each !== undefined) needs.set(id, each)
  }
  return needs
}
