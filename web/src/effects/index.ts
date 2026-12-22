import { createRegistry, parseRecipe as parse, type Recipe } from '../engine'
import { adjustments } from './adjust'
import { post } from './post'
import { styles } from './styles'

export const effects = [...adjustments, ...styles, ...post]

export const registry = createRegistry(effects)

/** Style names that stand for another style with some params set. */
export const styleAliases: Readonly<Record<string, { id: string; params: Record<string, number> }>> = {
  dense: { id: 'ascii', params: { columns: 228 } },
}

type Fields = Record<string, unknown>

/** `parseRecipe` for the shipped effects, which also takes the style aliases. */
export function parseRecipe(input: unknown): Recipe {
  const style = (input as { style?: Fields } | null | undefined)?.style
  const alias = styleAliases[style?.id as string]
  if (!alias) return parse(input, registry)
  const params = style!.params as Fields | undefined
  return parse({ ...(input as Fields), style: { id: alias.id, params: { ...alias.params, ...params } } }, registry)
}
