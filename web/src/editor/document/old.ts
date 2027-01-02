/**
 * What projects and kept work from before the canvas hold: up to four looks side by side, which
 * share how the photo is developed, and merges of their finished pictures. Each node is a branch or
 * a merge, known by one number, and an output is each node that no merge takes.
 */
import { parsePicture, parseRecipe } from '../../effects'
import { maxLooks, maxMerges, secondsIn, type AnyRecipe, type Blend, type MergedRecipe, type MergeMask, type MergeNode, type PostStep, type Recipe } from '../../engine'
import type { Doc } from '../history'
import type { Positions } from './branches'
import { readSteps } from './lens'

export const mostBranches = maxLooks

/** One branch: what of the settings is its own, with the shared part written into its recipe. */
export type Branch = Pick<Doc, 'recipe' | 'source' | 'strength' | 'bypassed'> & { id: number }

/** The finished pictures of two nodes brought together. Its number is not that of any branch. */
export interface Merge {
  id: number
  /** The node below, and the one laid over it through the mask. */
  inputs: readonly [number, number]
  blend: Blend
  opacity: number
  mask?: MergeMask | undefined
  post: readonly PostStep[]
  seed: number
  /** The effects switched off without being forgotten. */
  bypassed?: readonly PostStep[] | undefined
}

export interface Branches {
  /** From the top of the graph down, at least one. */
  list: readonly Branch[]
  /** The id of the branch whose settings Studio shows. */
  selected: number
  merges?: readonly Merge[] | undefined
  /** The output Studio shows, where the selected branch is part of several. */
  output?: number | undefined
}

type Content = Omit<Branch, 'id'>

const withShared = (recipe: Recipe, { adjust, faceDetail }: Recipe): Recipe => ({ ...recipe, adjust, faceDetail })

/** A document's settings as a branch, without what it holds of the photo, which all branches share. */
const branchOf = (id: number, { recipe, source, strength, bypassed }: Content): Branch => ({
  id,
  recipe,
  source,
  ...(strength && { strength }),
  ...(bypassed?.length && { bypassed }),
})

export const single = (content: Content): Branches => ({ list: [branchOf(1, content)], selected: 1 })

export const mergeById = ({ merges = [] }: Branches, id: number): Merge | undefined => merges.find((merge) => merge.id === id)

/** Every node's number, the branches first. */
export const nodeIds = ({ list, merges = [] }: Branches): number[] => [...list, ...merges].map(({ id }) => id)

/** A node and everything it takes in, each after what goes into it. */
export function treeOf(branches: Branches, id: number): number[] {
  const seen = new Set<number>()
  const visit = (node: number) => {
    if (seen.has(node)) return
    for (const input of mergeById(branches, node)?.inputs ?? []) visit(input)
    seen.add(node)
  }
  visit(id)
  return [...seen]
}

/** The branches a node draws, the one below first. */
export const leavesOf = (branches: Branches, id: number): number[] => treeOf(branches, id).filter((node) => !mergeById(branches, node))

/** The nodes no merge takes, from the top: each is a picture of its own. */
export function outputs(branches: Branches): number[] {
  const taken = new Set((branches.merges ?? []).flatMap(({ inputs }) => inputs))
  const lane = (id: number) => Math.min(...leavesOf(branches, id).map((leaf) => branches.list.findIndex((branch) => branch.id === leaf)))
  return nodeIds(branches)
    .filter((id) => !taken.has(id))
    .sort((a, b) => lane(a) - lane(b))
}

/** The output Studio shows: the one asked for, as long as the selected branch is part of it. */
export function shownOutput(branches: Branches): number {
  const holding = outputs(branches).filter((id) => leavesOf(branches, id).includes(branches.selected))
  return holding.find((id) => id === branches.output) ?? holding[0]!
}

function compose(branches: Branches, id: number): AnyRecipe {
  const own = (leaf: number) => branches.list.find((branch) => branch.id === leaf)!.recipe
  const first = own(leavesOf(branches, id)[0]!)
  return parsePicture({
    version: 2,
    adjust: first.adjust,
    faceDetail: first.faceDetail,
    seconds: secondsIn(first),
    nodes: treeOf(branches, id).map((node) => {
      const merge = mergeById(branches, node)
      if (merge) {
        const { inputs, blend, opacity, mask, post, seed } = merge
        return { id: String(node), type: 'merge', inputs: inputs.map(String), blend, opacity, ...(mask && { mask }), post, seed }
      }
      const { version: _, adjust: __, faceDetail: ___, motion, ...fields } = own(node)
      return { id: String(node), type: 'look', ...fields, ...(motion?.effects.length && { motion: { effects: motion.effects } }) }
    }),
  })
}

/** The branches that share a picture with one, through any merges. */
function together({ merges = [] }: Branches, branches: Branches, id: number): Set<number> {
  const group = new Set([id])
  const trees = merges.map((merge) => leavesOf(branches, merge.id))
  for (let size = 0; size < group.size; ) {
    size = group.size
    for (const leaves of trees) {
      if (leaves.some((leaf) => group.has(leaf))) for (const leaf of leaves) group.add(leaf)
    }
  }
  return group
}

function lasting(recipe: Recipe, seconds: number): Recipe {
  const effects = recipe.motion?.effects ?? []
  return parseRecipe({ ...recipe, motion: { seconds, effects } })
}

/** With one loop length for all that are merged: that of the branch `from`. */
export function inStep(branches: Branches, from: number): Branches {
  if (!branches.merges) return branches
  const seconds = secondsIn(branches.list.find((branch) => branch.id === from)!.recipe)
  const group = together(branches, branches, from)
  if (branches.list.every((branch) => !group.has(branch.id) || secondsIn(branch.recipe) === seconds)) return branches
  return {
    ...branches,
    list: branches.list.map((branch) =>
      group.has(branch.id) && secondsIn(branch.recipe) !== seconds ? { ...branch, recipe: lasting(branch.recipe, seconds) } : branch,
    ),
  }
}

/** A merge as a project holds it, which knows the nodes by their places: branches first, from 1. */
export type SavedMerge = Omit<Merge, 'id'>

/** What projects and kept work of before hold of several branches. */
export interface SavedBranches {
  branches: readonly Recipe[]
  selected: number
  /** The effects switched off in each branch. Left out where there is none. */
  bypassed?: readonly (readonly PostStep[])[]
  merges?: readonly SavedMerge[]
  /** The place of the output that is shown, with merges. */
  output?: number
}

/** The merges of a saved project, checked as the pictures they make. Throws where they make none. */
function readMerges(branches: Branches, saved: unknown, output: unknown): Branches {
  if (!Array.isArray(saved) || saved.length > maxMerges) throw new Error(`A project holds at most ${maxMerges} merges.`)
  const count = branches.list.length + saved.length
  const node = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 1 && (value as number) <= count
  const merges = Array.from(saved, (each: unknown, i): Merge => {
    const { inputs, bypassed, ...merge } = (each ?? {}) as Record<string, unknown>
    const id = branches.list.length + i + 1
    if (!Array.isArray(inputs) || inputs.length !== 2 || !inputs.every(node) || inputs[0] === inputs[1]) {
      throw new Error('A merge does not name two nodes.')
    }
    return { ...(merge as unknown as Merge), id, inputs: [inputs[0]!, inputs[1]!], ...(bypassed !== undefined && { bypassed: readSteps(bypassed) }) }
  })
  const takes = (id: number, path: Set<number>): boolean =>
    path.has(id) || (merges.find((merge) => merge.id === id)?.inputs.some((input) => takes(input, new Set([...path, id]))) ?? false)
  if (merges.some(({ id }) => takes(id, new Set()))) throw new Error('A merge takes in its own picture.')
  const joined: Branches = { ...branches, merges }
  const checked = merges.map((merge): Merge => {
    // Composing the picture checks it.
    const { nodes } = compose(joined, merge.id) as MergedRecipe
    const { blend, opacity, mask, post, seed } = nodes.at(-1) as MergeNode
    return { id: merge.id, inputs: merge.inputs, blend, opacity, ...(mask && { mask }), post, seed, ...(merge.bypassed && { bypassed: merge.bypassed }) }
  })
  return inStep({ ...branches, merges: checked, ...(node(output) && { output }) }, branches.selected)
}

/**
 * The branches of a saved project, which shares the settings of its selected one. Throws where
 * the file holds no list of up to four looks and a place in it.
 */
export function readBranches(
  saved: { branches?: unknown; selected?: unknown; bypassed?: unknown; merges?: unknown; output?: unknown },
  source: (recipe: Recipe) => Doc['source'],
): Branches {
  const { branches, selected, bypassed = [], merges, output } = saved
  if (!Array.isArray(bypassed)) throw new Error('The switched off effects are no list.')
  if (!Array.isArray(branches) || !branches.length || branches.length > mostBranches) {
    throw new Error(`A project holds from 1 to ${mostBranches} branches.`)
  }
  if (!Number.isInteger(selected) || !branches[selected as number]) throw new Error('The selected branch is not in the project.')
  // A hole in the list is no look either, and `map` would pass over it.
  const recipes = Array.from(branches, (branch) => parseRecipe(branch))
  const shared = recipes[selected as number]!
  const read = {
    list: recipes.map((recipe, i) => {
      const whole = withShared(recipe, shared)
      return branchOf(i + 1, { recipe: whole, source: source(whole), bypassed: bypassed[i] ? readSteps(bypassed[i]) : undefined })
    }),
    selected: (selected as number) + 1,
  }
  return merges === undefined ? read : readMerges(read, merges, output)
}

/** The positions of a saved project. Throws where they are none. */
export function readPositions(saved: unknown): Positions {
  if (typeof saved !== 'object' || saved === null || Array.isArray(saved)) throw new Error('The node positions are no list of places.')
  return Object.fromEntries(
    Object.entries(saved).map(([id, place]) => {
      const { x, y } = (place ?? {}) as { x?: unknown; y?: unknown }
      if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error('A node position is not a place.')
      return [id, { x: x as number, y: y as number }]
    }),
  )
}

/** The positions under the ids that a project's branches have when it is opened: 1 from the top down. */
export function renumbered(positions: Positions, branches: readonly number[]): Positions {
  return Object.fromEntries(
    Object.entries(positions).flatMap(([id, place]) => {
      const [, branch, rest] = /^(\d+):(.*)$/.exec(id) ?? []
      if (!branch) return [[id, place]]
      const at = branches.indexOf(Number(branch))
      return at < 0 ? [] : [[`${at + 1}:${rest}`, place]]
    }),
  )
}

