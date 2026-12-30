import { describe, expect, test } from 'vitest'
import { parsePicture, parseRecipe } from '../../src/effects'
import { isMerged, looksIn, type MergedRecipe } from '../../src/engine'

const look = (id: string, style = 'ascii') => ({ id, type: 'look', style: { id: style } })
const merge = (id: string, first: string, second: string, more: object = {}) => ({ id, type: 'merge', inputs: [first, second], ...more })
const merged = (nodes: unknown[], more: object = {}) => ({ version: 2, nodes, ...more })
const two = [look('a'), look('b', 'dither'), merge('m', 'a', 'b')]

/** `count` merges, each taking the one before and another look, of which there are four to use. */
const chain = (count: number) => {
  const nodes: unknown[] = [look('l0'), look('l1'), look('l2'), look('l3')]
  for (let i = 1; i <= count; i++) nodes.push(merge(`m${i}`, i === 1 ? 'l0' : `m${i - 1}`, `l${((i - 1) % 3) + 1}`))
  return merged(nodes)
}

test('a recipe without a merge stays version 1, to the byte', () => {
  const recipe = parseRecipe({ version: 1, style: { id: 'ascii' }, post: [{ id: 'grain' }] })
  expect(JSON.stringify(parsePicture(recipe))).toBe(JSON.stringify(recipe))
})

test('a merge is filled in, and reads back as it was written', () => {
  const parsed = parsePicture(merged(two)) as MergedRecipe
  expect(isMerged(parsed)).toBe(true)
  expect(parsed.nodes[2]).toEqual({ id: 'm', type: 'merge', inputs: ['a', 'b'], blend: 'normal', opacity: 1, post: [], seed: 1 })
  expect(parsePicture(JSON.parse(JSON.stringify(parsed)))).toEqual(parsed)
  expect(looksIn(parsed).map((each) => [each.version, each.style.id])).toEqual([
    [1, 'ascii'],
    [1, 'dither'],
  ])
})

test('what the sides share stands beside the nodes and reaches each of them', () => {
  const nodes = [{ ...look('a'), motion: { effects: [{ id: 'shimmer' }] } }, two[1], two[2]]
  const parsed = parsePicture(merged(nodes, { seconds: 6, faceDetail: 0.2, adjust: { auto: false } })) as MergedRecipe
  const [first, second] = looksIn(parsed)
  expect(first!.motion).toMatchObject({ seconds: 6, effects: [{ id: 'shimmer' }] })
  expect(second!.motion).toEqual({ seconds: 6, effects: [] })
  expect([second!.faceDetail, second!.adjust.auto]).toEqual([0.2, false])
})

test.each([
  ['auto', { source: 'person' }, { source: 'person', invert: false, softness: 0 }],
  ['gradient', { source: 'gradient' }, { source: 'gradient', invert: false, softness: 1, angle: 90, shape: 'linear' }],
  ['shape', { source: 'shape' }, { source: 'shape', invert: false, softness: 0, strokes: [] }],
])('a %s mask is filled in', (_, mask, filled) => {
  const parsed = parsePicture(merged([two[0], two[1], merge('m', 'a', 'b', { mask })])) as MergedRecipe
  expect(parsed.nodes[2]).toMatchObject({ mask: filled })
})

test('merges merge up to four, and a fifth is refused with the reason', () => {
  expect((parsePicture(chain(4)) as MergedRecipe).nodes).toHaveLength(8)
  expect(() => parsePicture(chain(5))).toThrow('nodes: hold 5 merges, and a picture takes 4 at most')
})

test('a fifth look is refused', () => {
  const five = ['a', 'b', 'c', 'd', 'e'].map((id) => look(id))
  const nodes = [...five, merge('m', 'a', 'b'), merge('n', 'm', 'c'), merge('o', 'n', 'd'), merge('p', 'o', 'e')]
  expect(() => parsePicture(merged(nodes))).toThrow('nodes: hold 5 looks, and a picture takes 4 at most')
})

test('a node may go into two merges', () => {
  const nodes = [look('a'), look('b'), merge('m', 'a', 'b'), merge('n', 'm', 'a')]
  expect((parsePicture(merged(nodes)) as MergedRecipe).nodes).toHaveLength(4)
})

const loop = [look('a'), look('b'), merge('m', 'a', 'n'), merge('n', 'm', 'b')]
const strokes = (points: unknown) => merge('m', 'a', 'b', { mask: { source: 'shape', strokes: [{ radius: 0.1, points }] } })

test.each<[string, unknown, string]>([
  ['a loop', merged(loop), 'nodes[2].inputs[1]: must name a node listed before this one, so that no loop can form'],
  ['a merge of itself', merged([look('a'), merge('m', 'a', 'm')]), 'nodes[1].inputs[1]: must name a node listed before'],
  ['one node twice', merged([look('a'), merge('m', 'a', 'a')]), 'nodes[1].inputs: must name two different nodes'],
  ['one input', merged([look('a'), { id: 'm', type: 'merge', inputs: ['a'] }]), 'nodes[1].inputs: must name two nodes'],
  ['no merge', merged([look('a')]), 'nodes: hold no merge; a picture without one is a recipe of version 1'],
  ['no nodes', merged([]), 'nodes: must be a list'],
  ['a look nothing takes', merged([look('a'), look('b'), look('c'), merge('m', 'a', 'b')]), 'nodes[2]: is not used'],
  ['a look last', merged([...two, look('c')]), 'nodes[3]: must be a merge'],
  ['a name twice', merged([look('a'), look('a'), merge('m', 'a', 'a')]), 'nodes[1].id: "a" is already taken'],
  ['an unknown kind of node', merged([{ id: 'a', type: 'image' }, ...two]), 'nodes[0].type: must be one of look, merge'],
  ['an unknown style', merged([look('a', 'none'), two[1], two[2]]), 'nodes[0].style.id: unknown style "none"'],
  ['shared settings in a node', merged([{ ...look('a'), adjust: {} }, two[1], two[2]]), 'nodes[0].adjust: is set for the whole picture'],
  ['a loop length in a node', merged([{ ...look('a'), motion: { seconds: 4 } }, two[1], two[2]]), 'nodes[0].motion.seconds: is set for the whole picture'],
  ['an unknown effect of a merge', merged([two[0], two[1], merge('m', 'a', 'b', { post: [{ id: 'none' }] })]), 'nodes[2].post[0].id: unknown post effect'],
  ['an unknown blend', merged([two[0], two[1], merge('m', 'a', 'b', { blend: 'add' })]), 'nodes[2].blend: must be one of'],
  ['an opacity above 1', merged([two[0], two[1], merge('m', 'a', 'b', { opacity: 2 })]), 'nodes[2].opacity: must be a number from 0 to 1'],
  ['an unknown mask', merged([two[0], two[1], merge('m', 'a', 'b', { mask: { source: 'hair' } })]), 'nodes[2].mask.source: must be one of'],
  ['an angle on a person mask', merged([two[0], two[1], merge('m', 'a', 'b', { mask: { source: 'person', angle: 1 } })]), 'nodes[2].mask.angle: is not a known field'],
  ['half a point', merged([two[0], two[1], strokes([0.5])]), 'nodes[2].mask.strokes[0].points: must be a list of x, y pairs'],
  ['too many points', merged([two[0], two[1], strokes(Array(8002).fill(0))]), 'nodes[2].mask.strokes: must hold at most 4000 points'],
  ['a later version', { version: 3, nodes: two }, 'version: must be 1, or 2 for a merged picture'],
])('%s is refused', (_, input, message) => {
  expect(() => parsePicture(input)).toThrow(message)
})

describe('an app that knows version 1 alone', () => {
  test('refuses a merged recipe', () => {
    expect(() => parseRecipe(parsePicture(merged(two)))).toThrow('is not a known field')
  })
})
