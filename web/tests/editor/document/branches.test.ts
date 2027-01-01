/** Saved branches as a canvas: what each output draws, the places of the cards, and the way back. */
import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { recipeOf } from '../../../src/effects'
import type { Graph } from '../../../src/engine'
import { branchesOf, canvasOf, nodeFor } from '../../../src/editor/document/branches'
import { chainOf, rewritten } from '../../../src/editor/document/lens'
import { readBranches, type Branches } from '../../../src/editor/flow/branches'
import { outputs } from '../../../src/editor/flow/merges'
import { readPositions } from '../../../src/editor/flow/positions'

const fixture = (name: string) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'))
const expected = fixture('expected.json')
const source = () => ({ kind: 'look' as const, id: 'classic' })
const names = ['single', 'branches', 'merged', 'several', 'moving', 'rewired']

function opened(name: string) {
  const kept = fixture(`${name}.kept.json`)
  const branches: Branches = readBranches(kept, source)
  return { branches, positions: readPositions(kept.positions), ...canvasOf(branches, readPositions(kept.positions)) }
}

/** The picture of each output, by the node that the output's card stands for. */
function drawn(graph: Graph, branches: Branches) {
  const tops = branches.merges ? outputs(branches) : branches.list.map(({ id }) => id)
  return tops.map((id) => {
    const node = [`${id}:output`, ...graph.nodes.map((each) => each.id)].find((each) => graph.nodes.some((held) => held.id === each))!
    const end = tops.length > 1 ? node : graph.output!
    return JSON.parse(JSON.stringify(recipeOf({ ...graph, output: end })))
  })
}

describe.each(names)('saved %s', (name) => {
  test('draws from the canvas what each output drew', () => {
    const { branches, canvas } = opened(name)
    expect(drawn(canvas.graph, branches)).toEqual(expected[name].outputs)
    expect(JSON.parse(JSON.stringify(recipeOf(canvas.graph)))).toEqual(expected[name].outputs[expected[name].shown])
  })

  test('keeps the place of every card, under its node where it has one', () => {
    const { canvas, positions } = opened(name)
    for (const [card, place] of Object.entries(positions)) expect(canvas.positions[nodeFor(card, {})]).toEqual(place)
  })

  test('is read back as the branches and places it came from', () => {
    const { branches, positions, canvas, marks } = opened(name)
    const back = branchesOf(canvas, marks, source)!
    expect(JSON.parse(JSON.stringify(back.branches))).toEqual(JSON.parse(JSON.stringify(branches)))
    expect(back.positions).toEqual(positions)
  })

  test('gives the same branches each time it is read, so that their nodes are not drawn again', () => {
    const { canvas, marks } = opened(name)
    const [one, other] = [branchesOf(canvas, marks, source)!, branchesOf({ ...canvas, positions: {} }, marks, source)!]
    for (const [i, branch] of one.branches.list.entries()) expect(other.branches.list[i]).toBe(branch)
  })

  test('has in every style a chain that says its branch, and writes nothing for the same one', () => {
    const { branches, canvas } = opened(name)
    for (const { id, recipe } of branches.list) {
      expect(chainOf(canvas.graph, String(id))!.recipe).toEqual(recipe)
      expect(rewritten(canvas.graph, String(id), recipe)).toBe(canvas.graph)
    }
  })
})
