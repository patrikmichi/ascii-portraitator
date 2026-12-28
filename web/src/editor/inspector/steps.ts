import type { PostStep, Recipe } from '../../engine'
import { registry } from '../../effects'

/** The effect the colors hold: it has its place there and not among the other effects. */
export const colorFilterId = 'color-filter'

/** Post effects in the one order they apply in. */
export const ordered = (steps: readonly PostStep[]) => registry.post.flatMap(({ id }) => steps.find((each) => each.id === id) ?? [])

/** The recipe with this step, in place of the one of the same effect if it has one. */
export const withStep = (recipe: Recipe, step: PostStep): Recipe => ({
  ...recipe,
  post: ordered([step, ...recipe.post.filter(({ id }) => id !== step.id)]),
})

export const withoutStep = (recipe: Recipe, id: string): Recipe => ({ ...recipe, post: recipe.post.filter((each) => each.id !== id) })
