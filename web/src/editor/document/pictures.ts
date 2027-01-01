/** The user's pictures that image nodes name, which are held beside the documents. */
import type { Doc } from '../history'

const namesIn = (doc: Doc) =>
  doc.canvas?.graph.nodes.flatMap((node) => (node.type === 'image' && node.picture !== undefined ? [node.picture] : [])) ?? []

/** Those of `held` that one of the documents draws; `held` itself where that is all of them. */
export function picturesOf<T>(docs: readonly Doc[], held: Readonly<Record<string, T>>): Readonly<Record<string, T>> {
  const used = new Set(docs.flatMap(namesIn))
  const all = Object.keys(held)
  return all.every((name) => used.has(name)) ? held : Object.fromEntries(all.filter((name) => used.has(name)).map((name) => [name, held[name]!]))
}
