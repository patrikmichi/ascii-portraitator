import { describe, expect, test } from 'vitest'
import { graphOf, parseGraph, parsePicture, parseRecipe, recipeOf, registry } from '../../src/effects'
import { looks } from '../../src/looks'
import { checkCost, compile, looksOf, mostNodes, mostStyles, picturesHeld, RecipeError, type Graph } from '../../src/engine'

type Node = Record<string, unknown> & { id: string; type: string }

const photo = { id: 'photo', type: 'photo' }
const style = (id: string, input = 'photo', name = 'ascii', more: object = {}) => ({ id, type: 'style', input, style: { id: name }, ...more })
const effect = (id: string, input: string, name = id, more: object = {}) => ({ id, type: 'effect', input, effect: name, ...more })
const merge = (id: string, inputs: (string | object)[], more: object = {}) => ({
  id,
  type: 'merge',
  inputs: inputs.map((each) => (typeof each === 'string' ? { from: each } : each)),
  ...more,
})
const graph = (nodes: object[], output = (nodes.at(-1) as Node).id, more: object = {}) =>
  parseGraph({ version: 3, nodes, output, ...more })

const plan = (given: Graph, has?: (name: string) => boolean) => compile(given, registry, parseRecipe, has)

/** Photo, a style, an effect, another style, a merge with the photo and an effect over it. */
const example = [
  photo,
  style('ascii'),
  effect('grain', 'ascii'),
  style('mosaic', 'grain', 'mosaic'),
  merge('both', ['photo', { from: 'mosaic', blend: 'screen', opacity: 0.8 }]),
  effect('vignette', 'both'),
]

const rich = {
  version: 1,
  adjust: { auto: false, brightness: 0.2 },
  faceDetail: 0.2,
  style: { id: 'ascii', params: { columns: 90 } },
  backdrop: 'transparent',
  layers: [{ style: { id: 'halftone' }, area: 'all', opacity: 0.5 }],
  // In an order that no grouping by where a text lies would keep.
  texts: [{ content: 'over' }, { content: 'in', into: true }, { content: 'under', effects: true }],
  post: [{ id: 'grain' }, { id: 'vignette', scope: 'subject' }],
  seed: 7,
  motion: { seconds: 5, effects: [{ id: 'shimmer' }] },
}

const merged = {
  version: 2,
  adjust: { auto: false },
  seconds: 4,
  nodes: [
    { id: 'left', type: 'look', style: { id: 'ascii' }, post: [{ id: 'grain' }], texts: [{ content: 'a' }] },
    { id: 'right', type: 'look', style: { id: 'dither' } },
    { id: 'both', type: 'merge', inputs: ['left', 'right'], blend: 'screen', mask: { source: 'light' }, post: [{ id: 'bloom' }], seed: 3 },
    { id: 'third', type: 'look', style: { id: 'halftone' } },
    { id: 'all', type: 'merge', inputs: ['third', 'both'], opacity: 0.5 },
  ],
}

test.each<readonly [string, object]>([
  ['a recipe', { version: 1, style: { id: 'ascii' } }],
  ['a recipe with all a style holds', rich],
  ['a merged recipe', merged],
  ...looks.map(({ id, recipe }) => [`the ${id} look`, recipe] as const),
])('%s opens as a graph that is written as it was, to the byte', (_, recipe) => {
  const written = parsePicture(recipe)
  const opened = graphOf(written)
  expect(parseGraph(JSON.parse(JSON.stringify(opened)))).toEqual(opened)
  expect(JSON.stringify(recipeOf(opened))).toBe(JSON.stringify(written))
})

test('a graph gives every tool a node of its own', () => {
  const types = graphOf(parsePicture(merged)).nodes.map(({ type }) => type)
  expect(types).toEqual(['photo', 'adjust', 'style', 'text', 'effect', 'style', 'mask', 'merge', 'effect', 'style', 'merge'])
})

test('what no recipe can say stays a graph', () => {
  const unsaid = [
    example,
    [photo, style('a'), style('b', 'a', 'mosaic')],
    [photo, style('a'), effect('vignette', 'a'), effect('grain', 'vignette'), effect('late', 'grain', 'bloom')],
    [photo, style('a'), effect('grain', 'a'), effect('more', 'grain', 'grain')],
    [photo, effect('grain', 'photo')],
    [photo, style('a'), merge('m', ['photo', 'a'])],
    [photo, style('a'), { id: 't', type: 'text', input: 'a', text: { content: 'x' } }, merge('m', ['a', 't'])],
  ]
  for (const nodes of unsaid) expect(recipeOf(graph(nodes))).toBeUndefined()
})

test('effects wired in the fixed order join their style, and others are drawn one after another', () => {
  const names = registry.post.map(({ id }) => id)
  const [first, second] = names.indexOf('grain') < names.indexOf('vignette') ? ['grain', 'vignette'] : ['vignette', 'grain']
  const inOrder = plan(graph([photo, style('a'), effect('one', 'a', first), effect('two', 'one', second)]))
  expect(inOrder.out).toMatchObject({ kind: 'look', id: 'a' })
  const reversed = plan(graph([photo, style('a'), effect('one', 'a', second), effect('two', 'one', first)]))
  expect(reversed.out).toMatchObject({ kind: 'finish', id: 'two', post: [{ id: first }], from: { kind: 'look', id: 'a' } })
})

test('a style whose picture is taken twice is drawn once, without the effects of one taker', () => {
  const { out } = plan(graph([photo, style('a'), effect('g', 'a', 'grain'), merge('m', ['a', 'g'])]))
  expect(out).toMatchObject({ kind: 'blend', base: { kind: 'look', recipe: { post: [] } }, over: [{ step: { kind: 'finish' } }] })
  expect(out.kind === 'blend' && out.over[0]!.step.kind === 'finish' && out.over[0]!.step.from === out.base).toBe(true)
})

test('a text wired before a style is part of the photo, and one wired after effects lies over them', () => {
  const text = (id: string, input: string, more: object = {}) => ({ id, type: 'text', input, text: { content: id, ...more } })
  const before = plan(graph([photo, text('t', 'photo'), style('a', 't')])).out
  expect(looksOf(before)[0]!.texts).toMatchObject([{ into: true, effects: true }])
  const after = plan(graph([photo, style('a'), effect('g', 'a', 'grain'), text('t', 'g', { into: true })])).out
  expect(looksOf(after)[0]!.texts).toMatchObject([{ into: false, effects: false }])
})

test('a style reads a drawn picture as it is, and the photo as the adjust node says', () => {
  const [first, second] = looksOf(plan(graph([photo, style('a'), style('b', 'a')])).out)
  expect([first!.adjust.auto, second!.adjust.auto]).toEqual([true, false])
})

test('a node with nothing wired to it is kept, and breaks no other', () => {
  const nodes = [
    photo,
    style('a'),
    { id: 'loose', type: 'style', style: { id: 'mosaic' } },
    { id: 'picture', type: 'image' },
    merge('m', ['a', 'picture', {}]),
  ]
  const given = graph(nodes)
  expect(parseGraph(JSON.parse(JSON.stringify(given)))).toEqual(given)
  const { out, left } = plan(given)
  expect(out).toMatchObject({ kind: 'look', id: 'a' })
  expect(left).toEqual([{ field: 'nodes[3].picture', problem: 'needs a picture: choose one' }])
  expect(() => plan({ ...given, output: 'loose' })).toThrow('nodes[2].input: needs a picture: wire one into it')
})

test('an image whose picture was not given is left out and named', () => {
  const given = graph([photo, { id: 'i', type: 'image', picture: 'sand' }, merge('m', ['photo', 'i'])])
  expect(plan(given, () => true).out).toMatchObject({ kind: 'blend' })
  expect(plan(given, () => false)).toMatchObject({ out: { kind: 'photo' }, left: [{ field: 'nodes[1].picture' }] })
})

test('a switch passes on the input it is on, and the other is not drawn', () => {
  const given = graph([photo, style('a'), style('b', 'photo', 'mosaic'), { id: 's', type: 'switch', inputs: ['a', 'b'], on: 1 }])
  expect(plan(given).out).toMatchObject({ kind: 'look', id: 'b' })
})

describe('a graph is refused with the node and field', () => {
  const chain = (count: number) => Array.from({ length: count }, (_, i) => style(`s${i}`, i ? `s${i - 1}` : 'photo'))
  test.each([
    ['a loop', [photo, merge('m', ['photo', 'g']), effect('g', 'm', 'grain')], 'nodes[2].input: makes a loop'],
    ['a mask where a picture is needed', [photo, { id: 'k', type: 'mask', source: 'person' }, effect('g', 'k', 'grain')], 'nodes[2].input: needs a picture'],
    ['a picture where a mask is needed', [photo, merge('m', ['photo', { from: 'photo', mask: 'photo' }])], 'nodes[1].inputs[1].mask: needs a mask'],
    ['a wire from an end', [photo, { id: 'c', type: 'compare' }, effect('g', 'c', 'grain')], 'gives nothing to wire'],
    ['a wire to no node', [photo, effect('g', 'gone', 'grain')], 'nodes[1].input: there is no node "gone"'],
    ['an unknown type', [{ id: 'x', type: 'warp' }], 'nodes[0].type: unknown node type "warp"'],
    ['an unknown effect', [photo, effect('g', 'photo', 'nothing')], 'nodes[1].effect: unknown post effect'],
    ['a setting out of range', [photo, style('a', 'photo', 'ascii', { style: { id: 'ascii', params: { columns: 9000 } } })], 'nodes[1].style.params.columns'],
    ['effects on a style', [photo, style('a', 'photo', 'ascii', { post: [] })], 'nodes[1].post: belongs to an effect node each'],
    ['a field the type does not have', [{ ...photo, input: 'x' }], 'nodes[0].input: is not a known field'],
    ['two nodes of one name', [photo, photo], 'nodes[1].id'],
    ['too many styles', [photo, ...chain(mostStyles + 1)], `nodes[${mostStyles + 1}].type`],
  ])('%s', (_, nodes, message) => {
    expect(() => parseGraph({ version: 3, nodes })).toThrow(message)
  })

  test('too many nodes', () => {
    const nodes = Array.from({ length: mostNodes + 1 }, (_, i) => ({ id: `p${i}`, type: 'photo' }))
    expect(() => parseGraph({ version: 3, nodes })).toThrow(`at most`)
  })

  test('no output to draw, and an app that knows recipes alone', () => {
    expect(() => plan(parseGraph({ version: 3, nodes: [photo] }))).toThrow('output: names no node')
    expect(() => parsePicture(graph([photo]))).toThrow('version: must be 1, or 2 for a merged picture')
    expect(() => parseRecipe(graph([photo]))).toThrow(RecipeError)
  })
})

test('a graph that would hold too many pictures at a size is refused before it is drawn', () => {
  /** Each merge lies on the photo, inside the next one: every level holds one picture more. */
  const nested = (depth: number) => {
    const nodes: object[] = [photo, style('a')]
    for (let i = 1; i <= depth; i++) nodes.push(merge(`m${i}`, ['photo', i === 1 ? 'a' : `m${i - 1}`]))
    return plan(graph(nodes)).out
  }
  const largest = { width: 8192, height: 8192 }
  expect(picturesHeld(nested(1))).toBeLessThanOrEqual(4)
  expect(() => checkCost(nested(3), largest)).not.toThrow()
  expect(() => checkCost(nested(8), largest)).toThrow('pictures held at once')
  expect(() => checkCost(nested(8), { width: 2048, height: 2048 })).not.toThrow()
})
