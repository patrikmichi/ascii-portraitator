/** What Studio changes of one style, written into its nodes and no others. */
import { describe, expect, test } from 'vitest'
import { parseGraph, parseRecipe, recipeOf } from '../../../src/effects'
import type { Graph, Recipe } from '../../../src/engine'
import { chainOf, rewritten } from '../../../src/editor/document/lens'

const graph = (nodes: object[], output: string): Graph => parseGraph({ version: 3, nodes, output })
const style = (id: string, input: string, name = 'ascii') => ({ id, type: 'style', input, style: { id: name } })
const effect = (id: string, input: string) => ({ id, type: 'effect', input, effect: id })
const two = graph(
  [{ id: 'photo', type: 'photo' }, style('a', 'photo'), style('b', 'photo', 'dither'), effect('grain', 'a'), { id: 'both', type: 'merge', inputs: [{ from: 'grain' }, { from: 'b' }] }],
  'both',
)

const changed = (from: Graph, id: string, change: object): Graph => rewritten(from, id, parseRecipe({ ...chainOf(from, id)!.recipe, ...change }))
const idsOf = ({ nodes }: Graph) => nodes.map(({ id }) => id)
const node = (from: Graph, id: string) => from.nodes.find((each) => each.id === id)!

describe('a chain', () => {
  test.each([
    ['another style', { style: { id: 'braille' }, color: { mode: 'photo' } }],
    ['more effects', { post: [{ id: 'bloom' }, { id: 'grain', params: { amount: 0.9 } }] }],
    ['no effects', { post: [] }],
    ['texts', { texts: [{ content: 'IN', into: true }, { content: 'ON' }] }],
    ['other adjustments', { adjust: { auto: false, exposure: 0.4 }, faceDetail: 0.9 }],
    ['another loop', { motion: { seconds: 6, effects: [{ id: 'shimmer' }] } }],
  ])('says %s once written', (_, change) => {
    const made = changed(two, 'a', change)
    expect(chainOf(made, 'a')!.recipe).toEqual(parseRecipe({ ...chainOf(two, 'a')!.recipe, ...change }))
    expect(parseGraph(made)).toEqual(made)
    expect(recipeOf(made)).toBeDefined()
    // What shares the development, or the loop of the merged picture, takes those with it.
    expect(node(made, 'b')).toEqual({ ...node(two, 'b'), ...('adjust' in change && { input: 'adjust' }), ...('motion' in change && { seconds: 6 }) })
  })

  test('keeps the names of its nodes and what takes its picture', () => {
    const made = changed(two, 'a', { post: [{ id: 'grain', params: { amount: 0.1 } }, { id: 'vignette' }] })
    expect(idsOf(made)).toEqual(['photo', 'a', 'a:effect:vignette', 'grain', 'b', 'both'])
    expect(node(made, 'both')).toMatchObject({ inputs: [{ from: 'grain' }, { from: 'b' }] })
    const without = changed(made, 'a', { post: [] })
    expect(idsOf(without)).toEqual(['photo', 'a', 'b', 'both'])
    expect(node(without, 'both')).toMatchObject({ inputs: [{ from: 'a' }, { from: 'b' }] })
  })

  test('gives each of two equal texts a node of its own', () => {
    const one = changed(two, 'a', { texts: [{ content: 'Same' }] })
    const made = changed(one, 'a', { texts: [{ content: 'Same' }, { content: 'Same' }] })
    expect(new Set(idsOf(made)).size).toBe(made.nodes.length)
    expect(chainOf(made, 'a')!.recipe.texts).toHaveLength(2)
  })

  test('takes the output with its end', () => {
    const made = changed(graph([{ id: 'photo', type: 'photo' }, style('a', 'photo')], 'a'), 'a', { post: [{ id: 'grain' }] })
    expect(made.output).toBe('a:effect:grain')
  })

  test('ends where its picture is taken twice, so a change stays before that', () => {
    const shared = graph(
      [{ id: 'photo', type: 'photo' }, style('a', 'photo'), effect('grain', 'a'), effect('vignette', 'grain'), { id: 'x', type: 'export', input: 'grain' }],
      'vignette',
    )
    expect(chainOf(shared, 'a')!.tail.map(({ id }) => id)).toEqual(['grain'])
    const made = changed(shared, 'a', { post: [] })
    expect(node(made, 'vignette')).toMatchObject({ input: 'a' })
    expect(node(made, 'x')).toMatchObject({ input: 'a' })
  })

  test('over a drawn picture leaves the nodes before it alone', () => {
    const over = graph([{ id: 'photo', type: 'photo' }, style('a', 'photo'), style('b', 'a', 'dither')], 'b')
    const made = changed(over, 'b', { adjust: { auto: false, contrast: 0.5 } })
    expect(node(made, 'a')).toEqual(node(over, 'a'))
    expect(node(made, 'b')).toMatchObject({ input: 'adjust' })
    expect(node(made, 'adjust')).toMatchObject({ input: 'a' })
  })

  test('is none for a node that is no style', () => {
    expect(chainOf(two, 'grain')).toBeUndefined()
    expect(rewritten(two, 'grain', {} as Recipe)).toBe(two)
  })
})
