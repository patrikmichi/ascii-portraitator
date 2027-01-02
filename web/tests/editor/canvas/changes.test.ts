import { describe, expect, test } from 'vitest'
import { parseGraph, parsePicturable, parseRecipe, recipeOf } from '../../../src/effects'
import { mostNodes, type Graph } from '../../../src/engine'
import { entriesFor, fitting, found, type Entry } from '../../../src/editor/canvas/catalog'
import { addEntry, copied, joinMerge, loose, pasted, restyle, rewired, settled, withGraph, type Added } from '../../../src/editor/canvas/changes'
import { namesOf, portName } from '../../../src/editor/canvas/describe'
import { addGroup, connect, connectByHand, swapInputs, wiresInto } from '../../../src/editor/canvas/edit'
import { jobGraph, keysOf } from '../../../src/editor/canvas/jobs'
import { heightOf, leftToRight, placesOf, cardWidth, roomOf } from '../../../src/editor/canvas/layout'
import { needsOf } from '../../../src/editor/canvas/needs'
import { createPreviewQueue } from '../../../src/editor/canvas/previewQueue'
import type { Canvas } from '../../../src/editor/canvas/types'
import { forty, sample, twenty } from './graphs'

const graph = (nodes: object[], output?: string): Graph => parseGraph({ version: 3, nodes, ...(output && { output }) })
const canvas = (of: Graph): Canvas => ({ graph: of, positions: {} })
const empty = canvas(graph([]))
const wires = (of: Graph) => wiresInto(of).map(({ from, to, port }) => `${from}>${to}.${port}`)
const holds = (of: Graph) => expect(parseGraph(JSON.parse(JSON.stringify(of)))).toEqual(of)
const look = {
  kind: 'look' as const,
  id: 'glow',
  name: 'Glow',
  recipe: parseRecipe({ version: 1, style: { id: 'halftone' }, post: [{ id: 'grain' }] }),
}
const entries = entriesFor([look])
const entry = (key: string): Entry => entries.find((each) => each.key === key)!
const at = { x: 0, y: 0 }
const added = (result: Added | string): Added => {
  if (typeof result === 'string') throw new Error(result)
  return result
}

describe('the list of what can be added', () => {
  test('holds every type of node, with a name no other has', () => {
    const types = new Set(entries.flatMap((each) => ('type' in each ? [each.type] : [])))
    expect(types.size).toBe(12)
    expect(new Set(entries.map(({ key }) => key)).size).toBe(entries.length)
  })

  test('is searched by names and groups', () => {
    expect(found(entries, 'mer').map(({ label }) => label)).toContain('Merge')
    expect(found(entries, 'effects grain').map(({ label }) => label)).toEqual(['Grain'])
    expect(found(entries, 'nothing at all')).toEqual([])
  })

  test('offers a wire that is let go only what fits its end', () => {
    const takers = fitting(entries, { type: 'mask', end: 'takes' })
    expect(takers.map(({ key }) => key)).toEqual(['merge'])
    const givers = fitting(entries, { type: 'mask', end: 'gives' })
    expect(givers.map(({ key }) => key)).toEqual(['mask'])
    const after = fitting(entries, { type: 'picture', end: 'takes' }).map(({ key }) => key)
    expect(after).toContain('look:glow')
    expect(after).not.toContain('photo')
    expect(after).not.toContain('image')
  })
})

describe('adding', () => {
  test('every entry can be added to an empty canvas', () => {
    for (const each of entries) holds(added(addEntry(empty, each, { at })).canvas.graph)
  })

  test('puts a node on a wire', () => {
    const wire = { from: 'photo', to: 'ascii', port: 'input' }
    const { canvas: next, ids } = added(addEntry(canvas(sample), entry('effect:grain'), { at, wire }))
    expect(wires(next.graph)).toEqual([`${ids[0]}>ascii.input`, `photo>${ids[0]}.input`])
  })

  test('wires a node to the end of a wire that was let go, from either side', () => {
    const after = added(addEntry(canvas(sample), entry('merge'), { at, from: 'ascii' }))
    expect(wires(after.canvas.graph)).toContain('ascii>merge.inputs.0')
    const before = added(addEntry(canvas(sample), entry('mask'), { at, into: { to: after.ids[0]!, port: 'mask.0' } }))
    holds(before.canvas.graph)
  })

  test('adds a look as nodes that take the photo there is', () => {
    const { canvas: next, ids } = added(addEntry(canvas(sample), entry('look:glow'), { at }))
    expect(ids).toEqual(['style', 'grain'])
    expect(wires(next.graph)).toEqual(['photo>ascii.input', 'photo>style.input', 'style>grain.input'])
  })

  test('adds a photo with a look where there is none, and puts one on a wire', () => {
    expect(added(addEntry(empty, entry('look:glow'), { at })).ids).toEqual(['photo', 'style', 'grain'])
    const wire = { from: 'photo', to: 'ascii', port: 'input' }
    const { canvas: next } = added(addEntry(canvas(sample), entry('look:glow'), { at, wire }))
    expect(wires(next.graph)).toEqual(['grain>ascii.input', 'photo>style.input', 'style>grain.input'])
    holds(next.graph)
  })

  test('says why nothing more fits', () => {
    const full = canvas(graph(Array.from({ length: mostNodes }, (_, i) => ({ id: `p${i}`, type: 'photo' }))))
    expect(addEntry(full, entry('merge'), { at })).toMatch(/nodes at most/)
    expect(addEntry(full, entry('look:glow'), { at })).toMatch(/nodes at most/)
  })

  test('gives a style node another style and keeps its wires', () => {
    const next = restyle(canvas(sample), 'ascii', entry('style:halftone'))!
    expect(next.graph.nodes[1]).toMatchObject({ id: 'ascii', input: 'photo', style: { id: 'halftone' } })
    holds(next.graph)
    expect(restyle(canvas(sample), 'ascii', entry('look:glow'))!.graph.nodes[1]).toMatchObject({ style: { id: 'halftone' } })
    expect(restyle(canvas(sample), 'ascii', entry('merge'))).toBeUndefined()
  })

  test('joins a look to a merge as another input', () => {
    const merged = added(addEntry(canvas(sample), entry('merge'), { at, from: 'ascii' }))
    const { canvas: next } = added(joinMerge(merged.canvas, merged.ids[0]!, entry('look:glow'), at))
    expect(wires(next.graph)).toContain('grain>merge.inputs.1')
    holds(next.graph)
  })
})

describe('a look let go on a wire that carries a mask', () => {
  const masked = canvas(
    graph(
      [
        { id: 'photo', type: 'photo' },
        { id: 'person', type: 'mask', source: 'person' },
        { id: 'merge', type: 'merge', inputs: [{ from: 'photo' }, { from: 'photo', mask: 'person' }] },
      ],
      'merge',
    ),
  )

  test('takes the photo, and leaves the wire as it was', () => {
    const { canvas: next } = added(addEntry(masked, entry('look:glow'), { at, wire: { from: 'person', to: 'merge', port: 'mask.1' } }))
    holds(next.graph)
    expect(wires(next.graph)).toEqual(expect.arrayContaining(['person>merge.mask.1', 'photo>style.input', 'style>grain.input']))
  })

  test('takes the photo too where the mask is the end that was let go', () => {
    holds(added(addEntry(masked, entry('look:glow'), { at, from: 'person' })).canvas.graph)
  })
})

/** The added cards that lie on another one. */
function covering(of: Canvas, ids: readonly string[]) {
  const places = placesOf(of)
  const height = (id: string) => roomOf(of.graph.nodes.find((node) => node.id === id)!)
  return ids.filter((id) =>
    of.graph.nodes.some(({ id: other }) => {
      const [a, b] = [places[id]!, places[other]!]
      return other !== id && Math.abs(a.x - b.x) < cardWidth && a.y < b.y + height(other) && b.y < a.y + height(id)
    }),
  )
}

describe('where a node is put', () => {
  test('never on another, added one after another at one spot, and in view while there is room', () => {
    const view = { x: -400, y: -300, width: 1600, height: 900 }
    let now = canvas(sample)
    for (const key of ['merge', 'style:halftone', 'look:glow', 'image', 'mask', 'text']) {
      const made = added(addEntry(now, entry(key), { at }, { view }))
      expect(covering(made.canvas, made.ids)).toEqual([])
      now = made.canvas
    }
    const first = added(addEntry(canvas(sample), entry('merge'), { at }, { view }))
    const { x, y } = placesOf(first.canvas)[first.ids[0]!]!
    expect([x >= view.x, y >= view.y, x + cardWidth <= view.x + view.width, y < view.y + view.height]).toEqual([true, true, true, true])
  })
})

describe('copying', () => {
  test('keeps the wires among the copies and stands them aside', () => {
    const clip = copied(canvas(twenty), ['grain', 'bloom'])
    const { canvas: next, ids } = added(pasted(canvas(twenty), clip))
    expect(wires(next.graph)).toContain(`${ids[0]}>${ids[1]}.input`)
    const places = placesOf(next)
    // How they stood to one another is kept, clear of every other card.
    expect(places[ids[1]!]!.x - places[ids[0]!]!.x).toBe(places.bloom!.x - places.grain!.x)
    expect(covering(next, ids)).toEqual([])
    holds(next.graph)
  })

  test('stands each paste of one clip apart from the others', () => {
    const clip = copied(canvas(sample), ['ascii'])
    const once = added(pasted(canvas(sample), clip))
    const twice = added(pasted(once.canvas, clip))
    expect(twice.canvas.positions[twice.ids[0]!]).not.toEqual(twice.canvas.positions[once.ids[0]!])
  })

  test('says so where the graph holds no more styles', () => {
    const styles = canvas(graph(Array.from({ length: 8 }, (_, i) => ({ id: `s${i}`, type: 'style', style: { id: 'ascii' } }))))
    expect(pasted(styles, copied(styles, ['s0']))).toMatch(/styles at most/)
  })
})

describe('the shown and the chosen', () => {
  const change = (of: Canvas, next: Graph) => settled(of, withGraph(of, next))

  test('follow what is wired behind the shown node', () => {
    const start = settled(empty, canvas(sample))
    expect(start.graph.output).toBe('ascii')
    expect(start.chosen).toBe('ascii')
    const next = added(addEntry(start, entry('effect:grain'), { at, from: 'ascii' }))
    expect(settled(start, next.canvas).graph.output).toBe(next.ids[0])
  })

  test('do not follow into the input of a switch that is off', () => {
    const before = canvas(
      graph(
        [
          { id: 'photo', type: 'photo' },
          { id: 'ascii', type: 'style', input: 'photo', style: { id: 'ascii' } },
          { id: 'switch', type: 'switch', inputs: [null, null] },
        ],
        'ascii',
      ),
    )
    const into = (port: number) => settled(before, withGraph(before, connect(before.graph, { from: 'ascii', to: 'switch', port: `inputs.${port}` }))).graph.output
    expect(into(1)).toBe('ascii')
    expect(into(0)).toBe('switch')
  })

  test('stay where a node is added beside them', () => {
    const start = canvas(sample)
    expect(settled(start, added(addEntry(start, entry('style:halftone'), { at })).canvas).graph.output).toBe('ascii')
  })

  test('move on when their node goes, and are left out of an empty canvas', () => {
    const start = canvas(sample)
    const without = change(start, graph([{ id: 'photo', type: 'photo' }]))
    expect(without.graph.output).toBe('photo')
    expect(without.chosen).toBeUndefined()
    expect(change(start, graph([])).graph.output).toBeUndefined()
  })
})

describe('places', () => {
  test('are kept where given, and laid out beside the inputs where not', () => {
    const places = placesOf({ graph: sample, positions: { photo: { x: 10, y: 20 } } })
    expect(places.photo).toEqual({ x: 10, y: 20 })
    expect(places.ascii!.x).toBeGreaterThan(200)
  })

  test.each([twenty, forty])('cover no other card', (of) => {
    const places = placesOf({ graph: of, positions: {} })
    for (const a of of.nodes) {
      for (const b of of.nodes) {
        if (a === b || places[a.id]!.x !== places[b.id]!.x) continue
        const [upper, lower] = places[a.id]!.y < places[b.id]!.y ? [a, b] : [b, a]
        expect(places[lower.id]!.y).toBeGreaterThanOrEqual(places[upper.id]!.y + heightOf(upper))
      }
    }
    expect(leftToRight(of, places)[0]!.id).toBe('photo')
  })
})

describe('what a node needs', () => {
  const needs = (of: Graph) => Object.fromEntries(needsOf(of, namesOf(of), () => false))

  test('is said on the node, and on those that wait for it', () => {
    const of = graph([
      { id: 's', type: 'style', style: { id: 'ascii' } },
      { id: 'g', type: 'effect', input: 's', effect: 'grain' },
      { id: 'm', type: 'merge' },
      { id: 'i', type: 'image' },
      { id: 'c', type: 'compare', inputs: ['s', null] },
      { id: 'w', type: 'switch' },
    ])
    expect(needs(of)).toEqual({
      s: 'Needs a picture: wire one into its input.',
      g: 'Waiting for Style ASCII.',
      m: 'Needs a picture: wire one into an input.',
      i: 'Needs a picture: choose one.',
      c: 'Waiting for Style ASCII.',
      w: 'Needs a picture: wire one into First.',
    })
  })

  test('is nothing for a merge with one whole input', () => {
    const of = graph([
      { id: 'p', type: 'photo' },
      { id: 's', type: 'style', style: { id: 'ascii' } },
      { id: 'm', type: 'merge', inputs: [{ from: 's' }, { from: 'p' }] },
    ])
    expect(needs(of)).toEqual({ s: 'Needs a picture: wire one into its input.' })
  })
})

describe('what a preview is drawn from', () => {
  test('is the node and what leads into it', () => {
    expect(jobGraph(twenty, 'grain').nodes.map(({ id }) => id)).toEqual(['photo', 'adjust', 'ascii', 'grain'])
  })

  test('draws a mask as white through it over black', () => {
    const of = jobGraph(twenty, 'light')
    expect(of.output).toBe('__matte')
    holds(of)
  })

  test('keeps its key unless it changes', () => {
    const before = keysOf(twenty)
    const next = { ...twenty, nodes: twenty.nodes.map((node) => (node.id === 'vignette' ? { ...node, scope: 'subject' as const } : node)) }
    const after = keysOf(next)
    const changed = next.nodes.filter(({ id }) => before.get(id) !== after.get(id)).map(({ id }) => id)
    expect(changed).toEqual(['vignette', 'merge', 'dither', 'paper', 'text', 'preview', 'switch', 'compare', 'second', 'crt', 'name', 'export'])
  })
})

test('the queue takes the best rank first, and equals in turn', async () => {
  const drawn: string[] = []
  let again = 3
  const queue = createPreviewQueue<null>(
    async (id) => {
      drawn.push(id)
      if (again-- > 0) queue.request('selected', null)
    },
    (id) => (id === 'far' ? 2 : 0),
  )
  for (const id of ['far', 'selected', 'shown']) queue.request(id, null)
  await new Promise((resolve) => setTimeout(resolve))
  expect(drawn).toEqual(['selected', 'shown', 'selected', 'selected', 'far'])
})

test('inputs of a merge change places with their settings', () => {
  const next = swapInputs(twenty, 'merge', 0, 1)
  expect(next.nodes.find(({ id }) => id === 'merge')).toMatchObject({ inputs: [{ from: 'vignette', opacity: 0.8 }, { from: 'bloom' }] })
  expect(swapInputs(twenty, 'grain', 0, 1)).toBe(twenty)
})

test('nodes and ports are told apart by name', () => {
  const names = namesOf(twenty)
  expect(new Set(names.values()).size).toBe(names.size)
  expect(portName(twenty.nodes.find(({ id }) => id === 'compare')!, 'inputs.1')).toBe('Right')
})

test('only a node with nothing wired goes onto a wire', () => {
  expect(loose(sample, 'ascii')).toBe(false)
  expect(loose(graph([{ id: 'e', type: 'effect', effect: 'grain' }]), 'e')).toBe(true)
  expect(loose(graph([{ id: 'p', type: 'photo' }]), 'p')).toBe(false)
  expect(addGroup(sample, sample)!.ids).toEqual(['ascii-2'])
})

describe('a mask already over a merge at half', () => {
  const nodes = [
    { id: 'photo', type: 'photo' },
    { id: 'a', type: 'style', input: 'photo', style: { id: 'ascii' } },
    { id: 'h', type: 'style', input: 'photo', style: { id: 'halftone' } },
    { id: 'shade', type: 'mask', source: 'light' },
    { id: 'm', type: 'merge', inputs: [{ from: 'a' }, { from: 'h', mask: 'shade', opacity: 0.5 }] },
  ]
  const held = canvas(graph(nodes, 'm'))
  const opacities = (of: Graph) => of.nodes.flatMap((node) => (node.type === 'merge' ? [node.inputs[1]?.opacity] : []))

  test('keeps the opacity in a copy, pasted or duplicated', () => {
    const clip = copied(held, held.graph.nodes.map(({ id }) => id))
    const once = added(pasted(held, clip)).canvas
    expect(opacities(once.graph)).toEqual([0.5, 0.5])
    expect(opacities(added(pasted(once, copied(once, ['shade', 'm']))).canvas.graph)).toEqual([0.5, 0.5, 0.5])
  })

  test.each([
    ['a graph', held.graph],
    [
      'saved merged',
      parsePicturable({
        version: 2,
        nodes: [
          { id: 'a', type: 'look', style: { id: 'ascii' } },
          { id: 'h', type: 'look', style: { id: 'halftone' } },
          { id: 'm', type: 'merge', inputs: ['a', 'h'], opacity: 0.5, mask: { source: 'light' } },
        ],
      }),
    ],
  ])('keeps the opacity of %s look that is added, which draws as Studio does', (_, recipe) => {
    const saved = { kind: 'preset' as const, id: 'saved', name: 'Saved', recipe }
    const result = added(addEntry(empty, entriesFor([saved]).find((each) => 'look' in each)!, { at }))
    const made = settled(empty, result.canvas).graph
    expect(opacities(made)).toEqual([0.5])
    if ((recipe as { version: number }).version === 2) expect(recipeOf(made)).toEqual(recipe)
  })

  test('keeps the opacity when another mask takes its place', () => {
    const two = graph([...nodes, { id: 'other', type: 'mask', source: 'dark' }], 'm')
    expect(opacities(connectByHand(two, { from: 'other', to: 'm', port: 'mask.1' }))).toEqual([0.5])
  })

  test('has a first mask wired by hand show its picture whole', () => {
    const bare = graph(nodes.map((node) => (node.id === 'm' ? { ...node, inputs: [{ from: 'a' }, { from: 'h', opacity: 0.5 }] } : node)), 'm')
    expect(opacities(connectByHand(bare, { from: 'shade', to: 'm', port: 'mask.1' }))).toEqual([1])
    expect(opacities(connect(bare, { from: 'shade', to: 'm', port: 'mask.1' }))).toEqual([0.5])
  })
})

test('a node dropped on a wire moves what follows right by one distance, in its own row', () => {
  const chain = (ids: string[]) =>
    ids.map((id, i) => (id === 'photo' ? { id, type: 'photo' } : { id, type: 'effect', effect: 'grain', input: ids[i - 1] }))
  const before: Canvas = {
    graph: graph([...chain(['photo', 'a', 'b', 'c']), { id: 'new', type: 'effect', effect: 'grain' }], 'c'),
    positions: { photo: { x: 0, y: 0 }, a: { x: 300, y: 0 }, b: { x: 600, y: 0 }, c: { x: 900, y: 0 }, new: { x: 450, y: 40 } },
  }
  const dropped = graph(chain(['photo', 'a', 'new', 'b', 'c']), 'c')
  expect(rewired(before, dropped).positions).toEqual({ photo: { x: 0, y: 0 }, a: { x: 300, y: 0 }, new: { x: 600, y: 40 }, b: { x: 900, y: 0 }, c: { x: 1200, y: 0 } })
  // Past a card that stands in the way, all of them together.
  const crowded = { ...before, graph: graph([...before.graph.nodes, { id: 'aside', type: 'photo' }], 'c'), positions: { ...before.positions, aside: { x: 1300, y: 0 } } }
  const moved = rewired(crowded, graph([...dropped.nodes, { id: 'aside', type: 'photo' }], 'c')).positions
  expect([moved.b!.x - 600, moved.c!.x - 900]).toEqual([moved.b!.x - 600, moved.b!.x - 600])
  expect(moved.c!.x).toBeGreaterThanOrEqual(1300 + cardWidth)
  expect([moved.b!.y, moved.c!.y, moved.aside]).toEqual([0, 0, { x: 1300, y: 0 }])
})

test('a mask added from the port it is wired into shows the second picture whole', () => {
  const half = canvas(graph([{ id: 'photo', type: 'photo' }, { id: 'm', type: 'merge', inputs: [{ from: 'photo' }, { from: 'photo', opacity: 0.5 }] }], 'm'))
  const made = added(addEntry(half, entry('mask'), { at, exact: true, into: { to: 'm', port: 'mask.1' } })).canvas.graph
  expect(made.nodes.find((node) => node.type === 'merge')).toMatchObject({ inputs: [{}, { opacity: 1 }] })
})
