/** What nodes and their ports are called, which tells each from every other. */
import { registry } from '../../effects'
import type { Graph, GraphNode, NodeType } from '../../engine'

export const typeNames: Record<NodeType, string> = {
  photo: 'Photo',
  image: 'Image',
  text: 'Text',
  adjust: 'Adjust',
  style: 'Style',
  effect: 'Effect',
  merge: 'Merge',
  mask: 'Mask',
  switch: 'Switch',
  compare: 'Compare',
  preview: 'Preview',
  export: 'Export',
}

export const styleName = (id: string) => registry.styles.find((each) => each.id === id)!.label
export const effectName = (id: string) => registry.post.find((each) => each.id === id)!.label

function title(node: GraphNode): string {
  if (node.type === 'style') return `${typeNames.style} ${styleName(node.style.id)}`
  if (node.type === 'effect') return `${typeNames.effect} ${effectName(node.effect)}`
  return typeNames[node.type]
}

/** A name for every node; those that would share one are numbered. */
export function namesOf({ nodes }: Graph): Map<string, string> {
  const names = new Map<string, string>()
  const count = new Map<string, number>()
  const seen = new Map<string, number>()
  for (const node of nodes) count.set(title(node), (count.get(title(node)) ?? 0) + 1)
  for (const node of nodes) {
    const own = title(node)
    const nth = (seen.get(own) ?? 0) + 1
    seen.set(own, nth)
    names.set(node.id, count.get(own)! > 1 ? `${own} ${nth}` : own)
  }
  return names
}

/** What a port of a node is called. */
export function portName(node: GraphNode, port: string): string {
  const [kind, place] = port.split('.')
  const at = Number(place)
  if (kind === 'mask') return `Mask ${at + 1}`
  if (node.type === 'merge') return `Input ${at + 1}`
  if (node.type === 'switch') return at === 0 ? 'First' : 'Second'
  if (node.type === 'compare') return at === 0 ? 'Left' : 'Right'
  return 'Picture'
}
