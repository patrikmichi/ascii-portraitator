import { describe, expect, it } from 'vitest'
import { carried } from '../../../src/editor/flow/positions'
import { added, single, type Branches } from '../../../src/editor/flow/branches'
import { graphOf, type Graph } from '../../../src/editor/flow/graph'
import { layout } from '../../../src/editor/flow/layout'
import { readPositions } from '../../../src/editor/flow/positions'
import { createPreviewQueue } from '../../../src/editor/flow/previewQueue'
import { joined, joining, removal } from '../../../src/editor/flow/rules'
import { parseRecipe } from '../../../src/effects'
import { maxLayers } from '../../../src/engine'

const source = { kind: 'look' as const, id: 'one' }
const recipe = (id: string, extra: object = {}) => parseRecipe({ version: 1, style: { id }, ...extra })
const two = added(single({ recipe: recipe('ascii', { post: [{ id: 'grain' }] }), source }), {
  recipe: recipe('dither', { texts: [{ content: 'Hi' }] }),
  source,
})
const graph = graphOf(two)
const recipes = ({ list }: Branches) => list.map((branch) => branch.recipe)

/** Every node but an output leads somewhere, and every node but the photo is led to. */
const used = ({ nodes, edges }: Graph) =>
  nodes.every(({ id, type }) => (type === 'output' || edges.some((edge) => edge.source === id)) && (type === 'photo' || edges.some((edge) => edge.target === id)))

describe('connections', () => {
  it('join a style or a text of one branch to another as a layer', () => {
    const style = joining(graph, two, '2:style:0', '1:output')!
    const layered = joined(two, style, false)
    expect(layered.selected).toBe(1)
    expect(recipes(layered)[0]!.layers!.map((layer) => layer.style.id)).toEqual(['dither'])
    expect(graphOf(layered).nodes.some((node) => node.id === '1:combine')).toBe(true)

    const text = joining(graph, two, '2:text:0', '1:effect:grain')!
    expect(recipes(joined(two, text, false))[0]!.texts!.map(({ content }) => content)).toEqual(['Hi'])
  })

  it.each([
    ['adjust', '1:output'],
    ['2:style:0', 'adjust'],
    ['2:style:0', '1:style:0'],
    ['2:style:0', '2:output'],
    ['1:effect:grain', '2:output'],
    ['1:style:0', 'gone'],
  ])('are refused from %s to %s', (from, to) => {
    expect(joining(graph, two, from, to)).toBeUndefined()
  })

  it('are refused to a branch that has all the layers it can', () => {
    const full = added(single({ recipe: recipe('ascii', { layers: Array.from({ length: maxLayers }, () => ({ style: { id: 'halftone' } })) }), source }), {
      recipe: recipe('dither'),
      source,
    })
    expect(joining(graphOf(full), full, '2:style:0', '1:output')).toBeUndefined()
  })
})

describe('deleting', () => {
  it('takes a branch with its only style or its output, but never the last', () => {
    expect(removal(graph, two, '1:style:0')).toEqual({ branch: 1, kind: 'branch' })
    expect(removal(graph, two, '2:output')).toEqual({ branch: 2, kind: 'branch' })
    const one = single({ recipe: recipe('ascii'), source })
    expect(removal(graphOf(one), one, '1:style:0')).toBeUndefined()
    expect(removal(graphOf(one), one, '1:output')).toBeUndefined()
  })

  it('takes one of several layers, a text or an effect alone, and leaves the shared nodes', () => {
    const layered = joined(two, joining(graph, two, '2:style:0', '1:output')!, false)
    const gone = removal(graphOf(layered), layered, '1:style:0')!
    expect(gone.kind).toBe('change')
    expect(gone.kind === 'change' && gone.update(recipes(layered)[0]!).style.id).toBe('dither')
    expect(removal(graph, two, '1:effect:grain')).toEqual({ branch: 1, kind: 'effect', effect: 'grain' })
    const text = removal(graph, two, '2:text:0')!
    expect(text.kind === 'change' && text.update(recipes(two)[1]!).texts).toBeUndefined()
    for (const id of ['photo', 'adjust', '1:combine']) expect(removal(graphOf(layered), layered, id)).toBeUndefined()
  })

  it('leaves no node without a use', () => {
    const layered = joined(two, joining(graph, two, '2:style:0', '1:output')!, false)
    for (const branches of [two, layered]) expect(used(graphOf(branches))).toBe(true)
  })
})

describe('the layout', () => {
  it('puts columns side by side and branches below one another, with no two nodes in one place', () => {
    const layered = joined(two, joining(graph, two, '2:style:0', '1:output')!, false)
    const places = layout(graphOf(layered), [1, 2])
    expect(new Set(Object.values(places).map(({ x, y }) => `${x} ${y}`)).size).toBe(Object.keys(places).length)
    expect(places.photo!.x).toBeLessThan(places.adjust!.x)
    expect(places['2:output']!.y).toBeGreaterThan(places['1:style:1']!.y)
  })

  it('reads saved places, and refuses what is none', () => {
    expect(readPositions({ photo: { x: 1, y: 2, z: 3 } })).toEqual({ photo: { x: 1, y: 2 } })
    for (const bad of [null, [], { photo: null }, { photo: { x: 1, y: Infinity } }]) expect(() => readPositions(bad)).toThrow()
  })
})

it('draws one branch at a time, the preferred one first, and only the newest request of each', async () => {
  const drawn: string[] = []
  let running = 0
  const queue = createPreviewQueue<string>(async (id, job) => {
    expect(++running).toBe(1)
    await Promise.resolve()
    drawn.push(`${id} ${job}`)
    running--
  })
  queue.prefer(2)
  queue.request(1, 'old')
  queue.request(2, 'two')
  queue.request(3, 'three')
  queue.request(1, 'new')
  queue.forget(3)
  await new Promise((resolve) => setTimeout(resolve))
  expect(drawn).toEqual(['2 two', '1 new'])
})

describe('the places of nodes', () => {
  const of = (styles: string[], texts: string[] = []) => {
    const [bottom, ...layers] = styles.map((id) => ({ style: { id } }))
    return single({ recipe: parseRecipe({ version: 1, ...bottom, layers, texts: texts.map((content) => ({ content })) }), source })
  }
  const [a, b, c] = [{ x: 1, y: 1 }, { x: 2, y: 2 }, { x: 3, y: 3 }]

  it('follow their styles and texts when one before them is deleted', () => {
    const placed = { '1:style:0': a, '1:style:1': b, '1:text:0': a, '1:text:1': c, '1:output': c }
    const next = carried(placed, of(['ascii', 'dither'], ['one', 'two']), of(['dither'], ['two']))
    expect(next).toEqual({ '1:style:0': b, '1:text:0': c, '1:output': c })
  })

  it('follow their styles when they change their order, and stay while one is edited', () => {
    const placed = { '1:style:0': a, '1:style:1': b }
    expect(carried(placed, of(['ascii', 'dither']), of(['dither', 'ascii']))).toEqual({ '1:style:0': b, '1:style:1': a })
    expect(carried(placed, of(['ascii', 'dither']), of(['ascii', 'halftone']))).toBe(placed)
  })
})
