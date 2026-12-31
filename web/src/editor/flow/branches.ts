/**
 * The looks tried on one photo side by side. They share how the photo is developed, `adjust` and
 * `faceDetail`, and each holds everything else of its recipe.
 */
import { parsePicture, parseRecipe } from '../../effects'
import { maxLooks, maxMerges, type Blend, type MergedRecipe, type MergeMask, type MergeNode, type PostStep, type Recipe } from '../../engine'
import type { Doc } from '../history'
import { inStep, nodeIds, pictureOf, shownOutput } from './merges'

export const mostBranches = maxLooks

/** What a branch is called, by its place from the top. */
export const branchName = (index: number): string => `Branch ${index + 1}`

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

export const selectedBranch = ({ list, selected }: Branches): Branch => list.find(({ id }) => id === selected)!

export const select = (branches: Branches, id: number): Branches =>
  id !== branches.selected && branches.list.some((branch) => branch.id === id) ? { ...branches, selected: id } : branches

const shared = ({ adjust, faceDetail }: Recipe) => JSON.stringify([adjust, faceDetail])

/** A change made to the selected branch. What it changes of the shared settings, it changes for all. */
export function changed(branches: Branches, content: Content): Branches {
  const { list, selected } = branches
  const next = {
    ...branches,
    list: list.map((branch) => {
      if (branch.id === selected) return branchOf(selected, content)
      // By value: a recipe that was parsed again has new objects that say the same.
      const same = shared(branch.recipe) === shared(content.recipe)
      return same ? branch : { ...branch, recipe: withShared(branch.recipe, content.recipe) }
    }),
  }
  return inStep(next, selected)
}

/** A look put on the selected branch: beside others it leaves the shared settings as they are. */
export function applied(branches: Branches, content: Content): Branches {
  if (branches.list.length === 1) return changed(branches, content)
  return changed(branches, { ...content, recipe: withShared(content.recipe, selectedBranch(branches).recipe) })
}

/** With a new branch below the others, selected, or as they are when there are four. */
export function added(branches: Branches, content: Content): Branches {
  const { list } = branches
  if (list.length >= mostBranches) return branches
  const id = Math.max(...nodeIds(branches)) + 1
  const recipe = withShared(content.recipe, selectedBranch(branches).recipe)
  return { ...branches, list: [...list, branchOf(id, { ...content, recipe })], selected: id }
}

/** Without one merge, whose place `by` takes. A merge left with one input twice goes the same way. */
function without(merges: readonly Merge[], id: number, by: number): readonly Merge[] {
  const rest = merges
    .filter((merge) => merge.id !== id)
    .map((merge) => (merge.inputs.includes(id) ? { ...merge, inputs: merge.inputs.map((input) => (input === id ? by : input)) as [number, number] } : merge))
  const twice = rest.find(({ inputs }) => inputs[0] === inputs[1])
  return twice ? without(rest, twice.id, twice.inputs[0]) : rest
}

const withMerges = ({ merges: _, ...branches }: Branches, merges: readonly Merge[]): Branches =>
  merges.length ? { ...branches, merges } : { list: branches.list, selected: branches.selected }

/** Without a merge, whose first input takes its place. */
export function unmerged(branches: Branches, id: number): Branches {
  const merge = branches.merges?.find((each) => each.id === id)
  return merge ? withMerges(branches, without(branches.merges!, id, merge.inputs[0])) : branches
}

/** Without a branch; the last one stays. A merge of it leaves its other input in its place. */
export function removed(branches: Branches, id: number): Branches {
  const { list, selected } = branches
  const at = list.findIndex((branch) => branch.id === id)
  if (at < 0 || list.length === 1) return branches
  const rest = list.toSpliced(at, 1)
  let merges = branches.merges ?? []
  for (let used; (used = merges.find(({ inputs }) => inputs.includes(id))); ) {
    merges = without(merges, used.id, used.inputs.find((input) => input !== id)!)
  }
  return withMerges({ ...branches, list: rest, selected: id === selected ? rest[Math.min(at, rest.length - 1)]!.id : selected }, merges)
}

/** A merge as a project holds it, which knows the nodes by their places: branches first, from 1. */
export type SavedMerge = Omit<Merge, 'id'>

/** What a project of several branches holds of them. */
export interface SavedBranches {
  branches: readonly Recipe[]
  selected: number
  /** The effects switched off in each branch. Left out where there is none. */
  bypassed?: readonly (readonly PostStep[])[]
  merges?: readonly SavedMerge[]
  /** The place of the output that is shown, with merges. */
  output?: number
}

export function savedBranches(branches: Branches): SavedBranches {
  const { list, selected, merges } = branches
  const places = new Map(nodeIds(branches).map((id, i) => [id, i + 1]))
  return {
    branches: list.map(({ recipe }) => recipe),
    selected: list.findIndex(({ id }) => id === selected),
    ...(list.some(({ bypassed }) => bypassed) && { bypassed: list.map(({ bypassed }) => bypassed ?? []) }),
    ...(merges && {
      merges: merges.map(({ id: _, inputs, ...merge }) => ({ ...merge, inputs: [places.get(inputs[0])!, places.get(inputs[1])!] as const })),
      output: places.get(shownOutput(branches))!,
    }),
  }
}

/** Effect steps as a recipe would hold them. */
const readSteps = (steps: unknown): readonly PostStep[] => parseRecipe({ version: 1, style: { id: 'ascii' }, post: steps }).post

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
    const { nodes } = parsePicture(pictureOf(joined, merge.id)) as MergedRecipe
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
