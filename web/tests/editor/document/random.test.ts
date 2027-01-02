/** Made-up work of before, with merges of merges: every output draws what its branches drew. */
import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { pictureOfDoc } from '../../../src/editor/document/picture'
import { reduce, start, type Doc } from '../../../src/editor/history'
import { readKept, settingsEntry } from '../../../src/editor/keep/record'
import { readProject, writeProject } from '../../../src/editor/project/file'

const image = { width: 2, height: 2, data: new Uint8ClampedArray(16).fill(255) }
const made = JSON.parse(readFileSync(new URL('./fixtures/made.json', import.meta.url), 'utf8')) as { kept: unknown; outputs: unknown[] }[]

/** A merged picture as the tree it draws, whatever its nodes are called and in what order they stand. */
function tree(picture: { version: number; nodes?: { id: string; inputs?: string[] }[] }): unknown {
  if (picture.version !== 2) return picture
  const { nodes, ...shared } = picture as { nodes: { id: string; inputs?: string[] }[] }
  const of = (id: string): unknown => {
    const { id: _, inputs, ...node } = nodes.find((each) => each.id === id)!
    return { ...node, ...(inputs && { inputs: inputs.map(of) }) }
  }
  return { ...shared, output: of(nodes.at(-1)!.id) }
}

/** The picture of every output: each export node's, or else the shown one. */
function drawn(doc: Doc) {
  const { graph } = doc.canvas!
  const ends = graph.nodes.filter((node) => node.type === 'export').map(({ id }) => id)
  return (ends.length ? ends : [graph.output!]).map((output) => {
    const shown = reduce(start(doc), { type: 'canvas', update: (now) => ({ ...now, graph: { ...now.graph, output } }) }).present
    return tree(JSON.parse(JSON.stringify(pictureOfDoc(shown))))
  })
}

function read(settings: unknown): Doc {
  const read = readKept({ photo: { id: 'p', name: 'me.png', blob: new Blob() }, settings, mask: undefined, picture: undefined })
  if (read.kind !== 'work') throw new Error(read.kind)
  return read.work.doc
}

const sorted = (pictures: unknown[]) => pictures.map((each) => JSON.stringify(each)).sort()

test.each(made.map((each, i) => [i, each] as const))('made-up work %i draws the same after opening, saving, and as a project', async (_, { kept: settings, outputs }) => {
  const opened = read(settings)
  if (!opened.canvas) return expect([tree(JSON.parse(JSON.stringify(pictureOfDoc(opened))))]).toEqual(outputs)
  expect(sorted(drawn(opened))).toEqual(sorted(outputs))
  const kept = read(JSON.parse(JSON.stringify(settingsEntry({ doc: opened, cutout: false }, 'p'))))
  expect(sorted(drawn(kept))).toEqual(sorted(outputs))
  const file = await writeProject(image, { name: 'me.png', mask: undefined, cutout: false, frame: undefined, recipe: kept.recipe, canvas: kept.canvas, marks: kept.marks })
  const project = await readProject(file, async () => image)
  if (project.canvas) expect(project.canvas.graph).toEqual(kept.canvas!.graph)
})
