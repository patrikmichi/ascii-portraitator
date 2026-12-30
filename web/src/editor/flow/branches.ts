/**
 * The looks tried on one photo side by side. They share how the photo is developed, `adjust` and
 * `faceDetail`, and each holds everything else of its recipe.
 */
import { parseRecipe } from '../../effects'
import type { PostStep, Recipe } from '../../engine'
import type { Doc } from '../history'

export const mostBranches = 4

/** What a branch is called, by its place from the top. */
export const branchName = (index: number): string => `Branch ${index + 1}`

/** One branch: what of the settings is its own, with the shared part written into its recipe. */
export type Branch = Pick<Doc, 'recipe' | 'source' | 'strength' | 'bypassed'> & { id: number }

export interface Branches {
  /** From the top of the graph down, at least one. */
  list: readonly Branch[]
  /** The id of the branch Studio shows. */
  selected: number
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
export function changed({ list, selected }: Branches, content: Content): Branches {
  return {
    selected,
    list: list.map((branch) => {
      if (branch.id === selected) return branchOf(selected, content)
      // By value: a recipe that was parsed again has new objects that say the same.
      const same = shared(branch.recipe) === shared(content.recipe)
      return same ? branch : { ...branch, recipe: withShared(branch.recipe, content.recipe) }
    }),
  }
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
  const id = Math.max(...list.map((branch) => branch.id)) + 1
  const recipe = withShared(content.recipe, selectedBranch(branches).recipe)
  return { list: [...list, branchOf(id, { ...content, recipe })], selected: id }
}

/** Without a branch; the last one stays. */
export function removed(branches: Branches, id: number): Branches {
  const { list, selected } = branches
  const at = list.findIndex((branch) => branch.id === id)
  if (at < 0 || list.length === 1) return branches
  const rest = list.toSpliced(at, 1)
  return { list: rest, selected: id === selected ? rest[Math.min(at, rest.length - 1)]!.id : selected }
}

/** What a project of several branches holds of them. */
export interface SavedBranches {
  branches: readonly Recipe[]
  selected: number
  /** The effects switched off in each branch. Left out where there is none. */
  bypassed?: readonly (readonly PostStep[])[]
}

export const savedBranches = ({ list, selected }: Branches): SavedBranches => ({
  branches: list.map(({ recipe }) => recipe),
  selected: list.findIndex(({ id }) => id === selected),
  ...(list.some(({ bypassed }) => bypassed) && { bypassed: list.map(({ bypassed }) => bypassed ?? []) }),
})

/** Effect steps as a recipe would hold them. */
const readSteps = (steps: unknown): readonly PostStep[] => parseRecipe({ version: 1, style: { id: 'ascii' }, post: steps }).post

/**
 * The branches of a saved project, which shares the settings of its selected one. Throws where
 * the file holds no list of up to four looks and a place in it.
 */
export function readBranches(
  saved: { branches?: unknown; selected?: unknown; bypassed?: unknown },
  source: (recipe: Recipe) => Doc['source'],
): Branches {
  const { branches, selected, bypassed = [] } = saved
  if (!Array.isArray(bypassed)) throw new Error('The switched off effects are no list.')
  if (!Array.isArray(branches) || !branches.length || branches.length > mostBranches) {
    throw new Error(`A project holds from 1 to ${mostBranches} branches.`)
  }
  if (!Number.isInteger(selected) || !branches[selected as number]) throw new Error('The selected branch is not in the project.')
  // A hole in the list is no look either, and `map` would pass over it.
  const recipes = Array.from(branches, (branch) => parseRecipe(branch))
  const shared = recipes[selected as number]!
  return {
    list: recipes.map((recipe, i) => {
      const whole = withShared(recipe, shared)
      return branchOf(i + 1, { recipe: whole, source: source(whole), bypassed: bypassed[i] ? readSteps(bypassed[i]) : undefined })
    }),
    selected: (selected as number) + 1,
  }
}
