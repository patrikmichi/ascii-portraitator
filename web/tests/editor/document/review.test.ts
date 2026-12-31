/** A canvas as it is built node by node: what Studio does with its output, its names and its steps. */
import { readFileSync } from 'node:fs'
import { expect, test, vi } from 'vitest'
import { parseGraph, parsePicturable, parseRecipe } from '../../../src/effects'
import type { Graph } from '../../../src/engine'
import type { Canvas } from '../../../src/editor/canvas/types'
import { chainOf, rewritten } from '../../../src/editor/document/lens'
import { missingIn, pictureOfDoc } from '../../../src/editor/document/picture'
import { plainOf } from '../../../src/editor/document/saved'
import { marksOf, onCanvas, viewOf } from '../../../src/editor/document/state'
import { committed, reduce, start, type Doc } from '../../../src/editor/history'
import { readKept, settingsEntry } from '../../../src/editor/keep/record'
import { loadPresets } from '../../../src/editor/presets'
import { readLink, shareLink } from '../../../src/editor/project/share'

const fixture = (name: string) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'))

const source = { kind: 'look' as const, id: 'classic' }
const lone: Doc = { recipe: parseRecipe({ version: 1, style: { id: 'ascii' } }), source }
const style = (id: string, input: string, name = 'ascii') => ({ id, type: 'style', input, style: { id: name } })
const effect = (id: string, input: string, name = id) => ({ id, type: 'effect', input, effect: name })
const graphed = (nodes: object[], output: string): Graph => parseGraph({ version: 3, nodes: [{ id: 'photo', type: 'photo' }, ...nodes], output })
const on = (graph: Graph, chosen?: string): Doc => onCanvas(lone, () => ({ graph, positions: {}, ...(chosen && { chosen }) }))
const canvas = (doc: Doc, update: (now: Canvas) => Canvas) => reduce(start(doc), { type: 'canvas', update }).present
const ids = (doc: Doc) => doc.canvas!.graph.nodes.map(({ id }) => id)

test('a chain ends at the output, so that no edit takes its node away', () => {
  const graph = graphed([style('a', 'photo'), effect('vignette', 'a'), effect('grain', 'vignette')], 'vignette')
  expect(chainOf(graph, 'a')!.recipe.post.map(({ id }) => id)).toEqual(['vignette'])
  const made = rewritten(graph, 'a', parseRecipe({ ...chainOf(graph, 'a')!.recipe, post: [] }))
  expect(made.output).toBe('a')
  expect(parseGraph(made)).toEqual(made)
})

test('a node named after a long style keeps within the length of a name', () => {
  const long = 'x'.repeat(36)
  const graph = graphed([style(long, 'photo'), { id: 'spare', type: 'switch' }], long)
  let made = rewritten(graph, long, parseRecipe({ ...chainOf(graph, long)!.recipe, post: [{ id: 'grain' }, { id: 'chromatic-aberration' }], texts: [{ content: 'A' }, { content: 'B' }] }))
  made = parseGraph(made)
  expect(chainOf(made, long)!.recipe.post).toHaveLength(2)
  expect(new Set(made.nodes.map(({ id }) => id)).size).toBe(made.nodes.length)
})

const whole = graphed([style('a', 'photo'), { id: 'out', type: 'export', input: 'a' }], 'out')
const unwired: Graph = parseGraph({ ...whole, nodes: whole.nodes.map((node) => (node.id === 'out' ? { id: 'out', type: 'export' } : node)) })

test('a canvas whose output gives nothing says what is missing, and is kept as it is', () => {
  const doc = canvas(on(whole), (now) => ({ ...now, graph: unwired }))
  expect(missingIn(doc)).toBe('The export node needs a picture: wire one into it.')
  expect(() => pictureOfDoc(doc)).not.toThrow()
  const entry = JSON.parse(JSON.stringify(settingsEntry({ doc, cutout: false }, 'p')))
  const read = readKept({ photo: { id: 'p', name: 'me.png', blob: new Blob() }, settings: entry, mask: undefined, picture: undefined })
  if (read.kind !== 'work') throw new Error(read.kind)
  expect(read.work.doc.canvas).toEqual(doc.canvas)
  expect(missingIn(read.work.doc)).toBe(missingIn(doc))
})

test('kept work with a graph that is none is damaged, and not work to write over', () => {
  const entry = JSON.parse(JSON.stringify(settingsEntry({ doc: canvas(on(whole), (now) => ({ ...now, graph: unwired })), cutout: false }, 'p')))
  entry.canvas.graph.output = 'gone'
  const read = readKept({ photo: { id: 'p', name: 'me.png', blob: new Blob() }, settings: entry, mask: undefined, picture: undefined })
  expect(read.kind).toBe('damaged')
})

test('a canvas that could not be opened again is not taken on', () => {
  const warned = vi.spyOn(console, 'warn').mockImplementation(() => {})
  const doc = on(whole)
  expect(canvas(doc, (now) => ({ ...now, graph: { ...now.graph, output: 'gone' } }))).toBe(doc)
  warned.mockRestore()
})

test('moves of a drag and the last one that is not transient are one step', () => {
  const move = (x: number, transient?: boolean) => ({ type: 'canvas' as const, transient, update: (now: Canvas) => ({ ...now, positions: { a: { x, y: 0 } } }) })
  let history = start(on(whole))
  for (const x of [1, 2, 3]) history = reduce(history, move(x, true))
  history = reduce(history, move(4))
  expect(history.past).toHaveLength(1)
  expect(committed(history)).toEqual(history.present)
  expect(reduce(history, { type: 'undo' }).present.canvas!.positions).toEqual({})
})

test('what was known of a node does not pass to another of its name', () => {
  const graph = graphed([style('a', 'photo'), style('b', 'photo', 'dither')], 'a')
  const known = canvas(on(graph, 'a'), (now) => now)
  const marked: Doc = { ...known, marks: { b: { source, bypassed: [{ id: 'grain', params: {} } as never] } } }
  const gone = canvas(marked, (now) => ({ ...now, graph: graphed([style('a', 'photo')], 'a') }))
  const back = canvas(gone, (now) => ({ ...now, graph }))
  expect(marksOf(back).b).toBeUndefined()
})

test('choosing a style that is apart from the output shows its own result', () => {
  const graph = graphed([style('a', 'photo'), style('b', 'photo', 'dither'), effect('grain', 'b')], 'a')
  const chosen = canvas(on(graph, 'a'), (now) => ({ ...now, chosen: 'b' }))
  expect(chosen.canvas!.graph.output).toBe('grain')
  expect(chosen.recipe.style.id).toBe('dither')
  expect(viewOf(chosen)).toBeDefined()
  expect(reduce(start(on(graph, 'a')), { type: 'canvas', update: (now) => ({ ...now, chosen: 'b' }) }).past).toHaveLength(0)
})

test('choosing a style that the output is made of leaves the output', () => {
  const graph = graphed([style('a', 'photo'), style('b', 'photo', 'dither'), { id: 'both', type: 'merge', inputs: [{ from: 'a' }, { from: 'b' }] }], 'both')
  const chosen = canvas(on(graph, 'a'), (now) => ({ ...now, chosen: 'b' }))
  expect([chosen.canvas!.graph.output, chosen.recipe.style.id]).toEqual(['both', 'dither'])
})

test('adjustments changed and set back leave a recipe', () => {
  const edit = (doc: ReturnType<typeof start>, exposure: number) =>
    committed(reduce(doc, { type: 'edit', update: (now) => parseRecipe({ ...now, adjust: { ...now.adjust, exposure } }) }))
  const moved = onCanvas(lone, (now) => ({ ...now, positions: { photo: { x: 1, y: 1 } } }))
  const changed = edit(start(moved), 0.5)
  const back = edit(start(changed), moved.recipe.adjust.exposure as number)
  expect(ids(back)).toContain('adjust')
  expect(plainOf(back)).toEqual({ positions: { photo: { x: 1, y: 1 } }, bypassed: undefined })
})

test('a link of before still opens what it showed', () => {
  const expected = fixture('expected.json')
  for (const [name, link] of Object.entries(fixture('links.json') as Record<string, string>)) {
    const { outputs, shown } = expected[name]
    // A link leaves a painted mask behind.
    const shared = shareLink(parsePicturable(outputs[shown]), { origin: 'https://example.test', hostname: 'example.test', pathname: '/' })!
    expect(readLink(new URL(link).hash)).toEqual(readLink(new URL(shared).hash))
  }
})

test('the looks saved before still open what they showed', () => {
  const stored: Record<string, string> = fixture('presets.json')
  vi.stubGlobal('localStorage', { getItem: (key: string) => stored[key] ?? null })
  const expected = fixture('expected.json')
  const found = loadPresets()
  expect(found).toHaveLength(Object.values(stored).flatMap((list) => JSON.parse(list) as unknown[]).length)
  for (const { name, recipe } of found) {
    const { outputs, shown } = expected[name]
    expect(JSON.parse(JSON.stringify(recipe))).toEqual(outputs[shown])
  }
  vi.unstubAllGlobals()
})

const apart = graphed([style('a', 'photo'), style('b', 'photo', 'dither')], 'a')
const act = (update: (now: Canvas) => Canvas) => reduce(start(on(apart, 'a')), { type: 'canvas', update })
const shown = ({ present }: ReturnType<typeof start>) => [present.canvas!.graph.output, present.canvas!.chosen]

test.each([
  ['another output alone', (now: Canvas) => ({ ...now, graph: { ...now.graph, output: 'b' } })],
  ['the output and the chosen style together', (now: Canvas) => ({ ...now, graph: { ...now.graph, output: 'b' }, chosen: 'b' })],
])('setting %s is one step, which undo takes back', (_, update) => {
  const set = act(update)
  expect(shown(set)).toEqual(['b', 'b'])
  expect(set.past).toHaveLength(1)
  const undone = reduce(set, { type: 'undo' })
  expect(shown(undone)).toEqual(['a', 'a'])
  expect(shown(reduce(undone, { type: 'redo' }))).toEqual(['b', 'b'])
})

test('choosing alone is no step, though a result apart becomes the output with it', () => {
  const chosen = act((now) => ({ ...now, chosen: 'b' }))
  expect(shown(chosen)).toEqual(['b', 'b'])
  expect(chosen.past).toHaveLength(0)
})
