import { describe, expect, test } from 'vitest'
import { parseGraph } from '../../../src/effects'
import { mostInputs, mostStyles, type Graph, type NodeType } from '../../../src/engine'
import { add, connect, copy, disconnect, freshNode, insert, paste, portsOf, refusal, remove, takers, wiresInto } from '../../../src/editor/canvas/edit'

const chain = parseGraph({
  version: 3,
  nodes: [
    { id: 'photo', type: 'photo' },
    { id: 'a', type: 'style', input: 'photo', style: { id: 'ascii' } },
    { id: 'g', type: 'effect', input: 'a', effect: 'grain' },
    { id: 'p', type: 'mask', source: 'person' },
    { id: 'm', type: 'merge', inputs: [{ from: 'photo' }, { from: 'g', opacity: 0.5, mask: 'p' }] },
    { id: 'out', type: 'export', input: 'm' },
  ],
  output: 'out',
})

const wires = (graph: Graph) => wiresInto(graph).map(({ from, to, port }) => `${from}>${to}.${port}`)
/** What the editor holds is always a graph that the format takes. */
const holds = (graph: Graph) => expect(parseGraph(JSON.parse(JSON.stringify(graph)))).toEqual(graph)

const types: NodeType[] = ['photo', 'image', 'text', 'adjust', 'style', 'effect', 'merge', 'mask', 'switch', 'compare', 'preview', 'export']

test.each(types)('a %s node is added with nothing wired to it, on an empty canvas', (type) => {
  const { graph, id } = add({ version: 3, nodes: [] }, type)
  expect(id).toBeDefined()
  expect(wires(graph)).toEqual([])
  holds(graph)
})

test('no more styles are added than a canvas holds', () => {
  let graph: Graph = { version: 3, nodes: [] }
  for (let i = 0; i < mostStyles; i++) graph = add(graph, 'style').graph
  expect(add(graph, 'style')).toEqual({ graph })
  expect(add(graph, 'effect').id).toBe('grain')
})

test('a merge shows two inputs, and one free input more as they are taken', () => {
  const inputs = (from: number) => {
    let graph = add(add({ version: 3, nodes: [] }, 'photo').graph, 'merge').graph
    for (let i = 0; i < from; i++) graph = connect(graph, { from: 'photo', to: 'merge', port: `inputs.${i}` })
    holds(graph)
    return portsOf(graph.nodes[1]!).filter((port) => port.type === 'picture').length
  }
  expect([inputs(0), inputs(1), inputs(2), inputs(3), inputs(mostInputs)]).toEqual([2, 2, 3, 4, mostInputs])
})

describe('a wire that cannot be is refused with the reason', () => {
  test.each([
    ['a loop', { from: 'g', to: 'a', port: 'input' }, 'This would make a loop.'],
    ['a node into itself', { from: 'a', to: 'a', port: 'input' }, 'This would make a loop.'],
    ['a mask where a picture goes', { from: 'p', to: 'a', port: 'input' }, 'This input needs a picture, and this node gives a mask.'],
    ['a picture where a mask goes', { from: 'a', to: 'm', port: 'mask.0' }, 'This input needs a mask, and this node gives a picture.'],
    ['from an export', { from: 'out', to: 'a', port: 'input' }, 'Nothing can be wired from this node.'],
  ])('%s', (_, wire, reason) => {
    expect(refusal(chain, wire)).toBe(reason)
    expect(connect(chain, wire)).toBe(chain)
  })
})

test('deleting a node in a chain joins its neighbors, also several in a row', () => {
  const without = remove(chain, ['g'])
  expect(wires(without)).toContain('a>m.inputs.1')
  holds(without)
  expect(wires(remove(chain, ['g', 'a']))).toContain('photo>m.inputs.1')
  // A mask that is gone leaves its input without one, and the output moves to what led to it.
  const bare = remove(chain, ['p', 'out'])
  expect(wires(bare).some((wire) => wire.includes('mask'))).toBe(false)
  expect(bare.output).toBe('m')
  holds(bare)
})

test('a node dropped on a wire goes in between', () => {
  const { graph, id } = add(chain, 'effect', { effect: 'vignette' })
  const between = insert(graph, id!, { from: 'a', to: 'g', port: 'input' })
  expect(wires(between)).toEqual(expect.arrayContaining(['a>vignette.input', 'vignette>g.input']))
  holds(between)
  // A mask gives no picture to pass on.
  expect(insert(add(chain, 'mask').graph, 'mask', { from: 'a', to: 'g', port: 'input' }).nodes.find((node) => node.id === 'g')).toMatchObject({ input: 'a' })
})

test('pasted nodes are wired among themselves, under names of their own', () => {
  const { graph, ids } = paste(chain, copy(chain, ['a', 'g']))
  expect([...ids.values()]).toEqual(['a-2', 'g-2'])
  expect(wires(graph)).toContain('a-2>g-2.input')
  expect(wires(graph).some((wire) => wire.endsWith('>a-2.input'))).toBe(false)
  holds(graph)
})

test('a dropped wire is offered the nodes that take what it brings', () => {
  expect(takers('mask')).toEqual(['merge'])
  expect(takers('picture')).toEqual(['adjust', 'style', 'effect', 'text', 'merge', 'mask', 'switch', 'compare', 'preview', 'export'])
})

test('disconnecting an input leaves the node as one just added', () => {
  const free = disconnect(chain, { to: 'a', port: 'input' })
  expect(free.nodes[1]).not.toHaveProperty('input')
  holds(free)
  expect(freshNode('merge', 'm')).toEqual({ id: 'm', type: 'merge', inputs: [], seed: 1 })
})
