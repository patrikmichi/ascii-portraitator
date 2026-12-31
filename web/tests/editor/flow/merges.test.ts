/** Merges in the editor's document. */
import { expect, test } from 'vitest'
import { parsePicture, parseRecipe } from '../../../src/effects'
import { isMerged, secondsIn, type MergedRecipe, type Recipe } from '../../../src/engine'
import { added, readBranches, removed, single, unmerged, type Branches } from '../../../src/editor/flow/branches'
import {
  branchesFrom,
  leavesOf,
  mergeById,
  mergeEffect,
  merged,
  outputs,
  pictureOf,
  refusedInput,
  refusedMerge,
  rewired,
  setMerge,
  shownOutput,
  shownPicture,
  showOutput,
  swapped,
} from '../../../src/editor/flow/merges'
import { committed, openedDoc, reduce, start, type Doc, type History } from '../../../src/editor/history'
import { showing, viewOf } from '../../../src/editor/document/state'
import { savedBranches } from './saved'

const recipe = (style: string, changes: object = {}): Recipe => parseRecipe({ version: 1, style: { id: style }, ...changes })
const source = { kind: 'look' as const, id: 'x' }
const content = (style: string, changes: object = {}) => ({ recipe: recipe(style, changes), source })

/** Branches 1 to `count`, each of a style of its own. */
const branches = (count: number): Branches =>
  ['ascii', 'dither', 'halftone', 'full-block'].slice(1, count).reduce((all, style) => added(all, content(style)), single(content('ascii')))

const inputs = (all: Branches) => (all.merges ?? []).map((merge) => [merge.id, ...merge.inputs])
const stylesIn = (all: Branches, id: number) => {
  const picture = pictureOf(all, id)
  return isMerged(picture) ? picture.nodes.flatMap((node) => (node.type === 'look' ? [node.style.id] : [])) : [picture.style.id]
}

test('a merge of two branches is one output, which draws both', () => {
  const all = merged(branches(3), 1, 2)
  expect(inputs(all)).toEqual([[4, 1, 2]])
  expect(outputs(all)).toEqual([4, 3])
  expect(leavesOf(all, 4)).toEqual([1, 2])
  expect(stylesIn(all, 4)).toEqual(['ascii', 'dither'])
  expect(pictureOf(all, 3)).toBe(all.list[2]!.recipe)
  // The same object, which is what tells that nothing changed.
  expect(pictureOf(all, 4)).toBe(pictureOf(all, 4))
  expect(() => parsePicture(JSON.parse(JSON.stringify(pictureOf(all, 4))))).not.toThrow()
})

test('loops, one input twice and a fifth merge are refused with a reason', () => {
  let all = merged(merged(branches(4), 1, 2), 5, 3)
  expect(refusedMerge(all, 1, 1)).toBe('The two inputs of a merge must differ.')
  expect(refusedInput(all, 5, 0, 6)).toBe('A merge cannot take in its own picture.')
  expect(refusedInput(all, 5, 0, 5)).toBe('A merge cannot take in its own picture.')
  expect(refusedInput(all, 5, 0, 2)).toBe('The two inputs of a merge must differ.')
  expect(rewired(all, 5, 0, 6)).toBe(all)
  all = merged(merged(all, 6, 4), 7, 1)
  expect(all.merges).toHaveLength(4)
  expect(refusedMerge(all, 8, 2)).toBe('A photo takes 4 merges at most.')
  expect(merged(all, 8, 2)).toBe(all)
})

test('deleting a merge leaves its first input in its place', () => {
  const all = merged(merged(branches(3), 1, 2), 4, 3)
  expect(inputs(unmerged(all, 4))).toEqual([[5, 1, 3]])
  expect(outputs(unmerged(all, 4))).toEqual([5, 2])
  expect(inputs(unmerged(all, 5))).toEqual([[4, 1, 2]])
  expect(unmerged(unmerged(all, 4), 5).merges).toBeUndefined()
})

test('deleting a branch leaves each merge of it the other input', () => {
  const all = merged(merged(branches(3), 1, 2), 4, 3)
  expect(inputs(removed(all, 2))).toEqual([[5, 1, 3]])
  expect(inputs(removed(all, 3))).toEqual([[4, 1, 2]])
  // Two merges of one pair come to one input twice, which is no merge.
  const fan = merged(merged(merged(branches(3), 1, 2), 1, 3), 4, 5)
  expect(removed(removed(fan, 2), 3).merges).toBeUndefined()
})

test('a new branch takes a number that no merge has', () => {
  const all = added(merged(branches(2), 1, 2), content('halftone'))
  expect(all.list.map(({ id }) => id)).toEqual([1, 2, 4])
})

test('all that is merged loops as long as the branch that was changed', () => {
  const still = merged(branches(3), 1, 2)
  const doc: Doc = showing({ ...still.list[0]! }, { ...still, selected: 1 })
  const moving = reduce(start(doc), {
    type: 'edit',
    update: (now) => parseRecipe({ ...now, motion: { seconds: 6, effects: [{ id: 'shimmer' }] } }),
  })
  const seconds = viewOf(moving.present)!.branches.list.map((branch) => secondsIn(branch.recipe))
  // One loop for the whole canvas; a branch that does not move looks the same in any.
  expect(seconds).toEqual([6, 6, 6])
  expect(secondsIn(pictureOf(viewOf(moving.present)!.branches, 4))).toBe(6)
  const joined = merged(viewOf(moving.present)!.branches, 3, 4)
  expect(joined.list.map((branch) => secondsIn(branch.recipe))).toEqual([6, 6, 6])
})

test('the output shown holds the selected branch', () => {
  const all = merged(merged(branches(3), 1, 2), 1, 3)
  expect(outputs(all)).toEqual([4, 5])
  expect(shownOutput({ ...all, selected: 1, output: 5 })).toBe(5)
  expect(shownOutput({ ...all, selected: 2, output: 5 })).toBe(4)
  expect(showOutput({ ...all, selected: 2 }, 5).selected).toBe(1)
})

test('effects of a merge go off, on as they were, and away', () => {
  let all = merged(branches(2), 1, 2)
  const post = () => mergeById(all, 3)!
  all = mergeEffect(all, 3, 'vignette', 'on')
  all = mergeEffect(all, 3, 'grain', 'on')
  expect(post().post.map(({ id }) => id).toSorted()).toEqual(['grain', 'vignette'])
  all = mergeEffect(all, 3, 'grain', 'off')
  expect([post().post.map(({ id }) => id), post().bypassed!.map(({ id }) => id)]).toEqual([['vignette'], ['grain']])
  all = mergeEffect(all, 3, 'grain', 'on')
  expect(post().bypassed).toBeUndefined()
  all = mergeEffect(all, 3, 'vignette', 'gone')
  expect(post().post.map(({ id }) => id)).toEqual(['grain'])
})

/** Everything a merge holds, set to other than usual. */
function full(): Branches {
  let all = merged(merged(branches(3), 1, 2), 3, 4)
  all = setMerge(all, 4, { blend: 'screen', opacity: 0.5, mask: { source: 'shape', invert: true, softness: 0.2, strokes: [{ erase: false, radius: 0.1, points: [0.5, 0.5] }] } })
  all = mergeEffect(mergeEffect(mergeEffect(all, 5, 'grain', 'on'), 5, 'vignette', 'on'), 5, 'vignette', 'off')
  return swapped(all, 5)
}

test('a project reads back the merges it saved, whatever numbers they had', () => {
  const all = removed(added(full(), content('full-block')), 1)
  const saved = JSON.parse(JSON.stringify(savedBranches(all)))
  const read = readBranches(saved, () => source)
  expect(savedBranches(read)).toEqual(savedBranches(all))
  expect(isMerged(pictureOf(read, read.merges![0]!.id))).toBe(true)
})

test('a project with merges that make no picture is refused', () => {
  const saved = savedBranches(full())
  for (const merges of [
    [{ ...saved.merges![0]!, inputs: [1, 9] }],
    [{ ...saved.merges![0]!, inputs: [1, 1] }],
    [{ ...saved.merges![0]!, inputs: [1, 5] }, { ...saved.merges![1]!, inputs: [4, 2] }],
    [{ ...saved.merges![0]!, blend: 'add' }],
    Array(5).fill(saved.merges![0]),
    'no',
  ]) {
    expect(() => readBranches({ ...saved, merges }, () => source)).toThrow()
  }
})

test('a merged picture that is opened brings its branches and merges, and draws as it was', () => {
  const picture = pictureOf(full(), 5) as MergedRecipe
  const opened = branchesFrom(picture, () => source)
  expect(shownPicture({ recipe: opened.list[0]!.recipe, branches: opened })).toEqual(pictureOf(opened, shownOutput(opened)))
  expect(stylesIn(opened, shownOutput(opened))).toEqual(stylesIn(full(), 5))
  expect(viewOf(openedDoc('Shared look', picture))!.branches.list).toHaveLength(3)
})

test('each change to a merge is one step of undo, and a look replaces all of it', () => {
  const step = (history: History, update: (now: Branches) => Branches, transient?: boolean) =>
    reduce(history, { type: 'branches', update, transient })
  const two = branches(2)
  let history = start(showing({ ...two.list[0]! }, { ...two, selected: 1 }))
  history = step(history, (now) => merged(now, 1, 2))
  for (const opacity of [0.8, 0.6, 0.4]) history = step(history, (now) => setMerge(now, 3, { opacity }), true)
  expect(viewOf(committed(history))!.branches.merges![0]!.opacity).toBe(1)
  history = reduce(history, { type: 'commit' })
  expect(history.past).toHaveLength(2)
  history = reduce(history, { type: 'undo' })
  expect(viewOf(history.present)!.branches.merges![0]!.opacity).toBe(1)
  history = reduce(history, { type: 'undo' })
  expect(viewOf(history.present)!.branches.merges).toBeUndefined()
  history = reduce(reduce(history, { type: 'redo' }), { type: 'redo' })
  expect(viewOf(history.present)!.branches.merges![0]!.opacity).toBe(0.4)
  // Showing another output is no step.
  expect(reduce(history, { type: 'output', id: 3 }).past).toHaveLength(2)

  const applied = reduce(history, { type: 'apply', doc: openedDoc('Shared look', pictureOf(full(), 5)) })
  expect(viewOf(applied.present)!.branches.list).toHaveLength(3)
  expect(viewOf(reduce(applied, { type: 'undo' }).present)!.branches.list).toHaveLength(2)
})
