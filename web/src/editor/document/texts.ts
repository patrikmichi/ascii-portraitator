/** The texts that stay with the photo when a picture of several styles takes the place of another. */
import { maxTexts, type Graph, type Text } from '../../engine'
import { portsOf } from '../canvas/edit'
import type { Doc } from '../history'
import { textsOf } from '../text/texts'
import { chainOf, chosenStyle, nodeOf, rewritten } from './lens'
import { onCanvas } from './state'

/** The styles that a node's picture is made of, the one on top first. */
function stylesUnder(graph: Graph, id: string | undefined, seen = new Set<string>()): string[] {
  const node = nodeOf(graph, id)
  if (!node || seen.has(node.id)) return []
  seen.add(node.id)
  if (node.type === 'style') return [node.id]
  return portsOf(node)
    .filter((port) => port.type === 'picture')
    .reverse()
    .flatMap((port) => stylesUnder(graph, port.from, seen))
}

export const hasTexts = ({ canvas }: Doc): boolean => canvas!.graph.nodes.some((node) => node.type === 'text')

/** The texts of the shown picture, as many as one look holds. Those on top are kept first, and listed last. */
export function takenOver({ canvas, recipe }: Doc): { texts: Text[]; left: number } {
  const shown = canvas ? stylesUnder(canvas.graph, canvas.graph.output).map((id) => chainOf(canvas.graph, id)!.recipe) : [recipe]
  let texts: Text[] = []
  let left = 0
  for (const each of shown) {
    const own = textsOf(each)
    const room = Math.min(own.length, maxTexts - texts.length)
    texts = [...own.slice(own.length - room), ...texts]
    left += own.length - room
  }
  return { texts, left }
}

/** With the texts on the topmost style of the shown picture, which is chosen so that they can be edited. */
export function canvasTexts(doc: Doc, texts: readonly Text[]): Doc {
  if (!texts.length) return doc
  const { graph, chosen } = doc.canvas!
  const [top = chosenStyle(graph, chosen)] = stylesUnder(graph, graph.output)
  const next = onCanvas(doc, (canvas) => ({ ...canvas, chosen: top! }))
  return { ...next, recipe: { ...next.recipe, texts }, canvas: { ...next.canvas!, graph: rewritten(graph, top, { ...next.recipe, texts }) } }
}
