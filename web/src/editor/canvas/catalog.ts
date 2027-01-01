/** All that can be put on the canvas, by group, as the panel and the Add menu list it. */
import { registry, styleGroups } from '../../effects'
import { outputOf, type Picturable, type NodeType, type PortType } from '../../engine'
import { typeNames } from './describe'
import { takers, type NodeChoice } from './edit'

/** A look or a saved preset, added as the nodes that draw it. */
export interface CanvasLook {
  kind: 'look' | 'preset'
  id: string
  name: string
  recipe: Picturable
}

export type Entry = { key: string; label: string; group: string } & ({ type: NodeType; choice?: NodeChoice } | { look: CanvasLook })

const plain = (group: string, type: NodeType): Entry => ({ key: type, label: typeNames[type], group, type })

export function entriesFor(looks: readonly CanvasLook[]): Entry[] {
  return [
    ...(['photo', 'image', 'text'] as const).map((type) => plain('Pictures', type)),
    ...(['merge', 'mask', 'switch'] as const).map((type) => plain('Combine', type)),
    plain('Change', 'adjust'),
    ...(['preview', 'compare', 'export'] as const).map((type) => plain('Results', type)),
    ...styleGroups.flatMap((group) =>
      group.styles.map((id): Entry => ({ key: `style:${id}`, label: registry.styles.find((each) => each.id === id)!.label, group: `Styles, ${group.label}`, type: 'style', choice: { style: id } })),
    ),
    ...registry.post.map(({ id, label }): Entry => ({ key: `effect:${id}`, label, group: 'Effects', type: 'effect', choice: { effect: id } })),
    ...looks.map((look): Entry => ({ key: `${look.kind}:${look.id}`, label: look.name, group: 'Looks', look })),
  ]
}

/** The entries that every word of the search is in, by their names or their groups. */
export function found(entries: readonly Entry[], query: string): Entry[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  return entries.filter(({ label, group }) => words.every((word) => `${label} ${group}`.toLowerCase().includes(word)))
}

/** What a wire let go over an empty place can lead into, or come from where it was drawn from an input. */
export interface Fitting {
  type: PortType
  end: 'takes' | 'gives'
}

export function fitting(entries: readonly Entry[], { type, end }: Fitting): Entry[] {
  const takes = takers(type)
  return entries.filter((entry) => {
    // A look takes the photo and gives a picture.
    if ('look' in entry) return type === 'picture'
    return end === 'takes' ? takes.includes(entry.type) : outputOf(entry.type) === type
  })
}
