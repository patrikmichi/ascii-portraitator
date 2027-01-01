import {
  createRegistry,
  graphOf as open,
  parseGraph as parseNodes,
  parseMerged,
  parseRecipe as parse,
  recipeOf as said,
  RecipeError,
  type AnyRecipe,
  type Graph,
  type Recipe,
  compile,
  isGraph,
  looksIn,
  looksOf,
  stepsOf,
  type Picturable,
} from '../engine'
import { adjustments } from './adjust'
import { motion } from './motion'
import { post } from './post'
import { styles } from './styles'

export { colorFilterPresets, curvesPresets } from './post'
export { styleGroups, type StyleGroup } from './styles'

export const effects = [...adjustments, ...styles, ...post, ...motion]

export const registry = createRegistry(effects)

/** Style names that stand for another style with some params set. */
export const styleAliases: Readonly<Record<string, { id: string; params: Record<string, number> }>> = {
  dense: { id: 'ascii', params: { columns: 228 } },
}

type Fields = Record<string, unknown>

/** A recipe or layer with an alias of its style written out. */
function writtenOut(holder: unknown): unknown {
  const style = (holder as { style?: Fields } | null | undefined)?.style
  const alias = styleAliases[style?.id as string]
  if (!alias) return holder
  const { params = {} } = style!
  // Anything that is not an object of params goes through as it is, for the checks to refuse.
  const valid = typeof params === 'object' && params !== null && !Array.isArray(params)
  const merged = valid ? { ...alias.params, ...params } : params
  return { ...(holder as Fields), style: { ...style, id: alias.id, params: merged } }
}

/** `parseRecipe` for the shipped effects, which also takes the style aliases. */
export function parseRecipe(input: unknown): Recipe {
  const written = writtenOut(input)
  const layers = (written as Fields | null | undefined)?.layers
  return parse(Array.isArray(layers) ? { ...(written as Fields), layers: layers.map(writtenOut) } : written, registry)
}

/** A recipe of either version: one look, or a merge of several. */
export function parsePicture(input: unknown): AnyRecipe {
  const version = (input as Fields | null | undefined)?.version
  if (version === 2) return parseMerged(input, registry, parseRecipe)
  if (version !== undefined && version !== 1) throw new RecipeError('version', 'must be 1, or 2 for a merged picture')
  return parseRecipe(input)
}

/** `parseGraph` for the shipped effects, whose style nodes also take the style aliases. */
export const parseGraph = (input: unknown): Graph => parseNodes(input, registry, parseRecipe)

/** A recipe of either version as a graph that draws the same pixels. */
export const graphOf = (recipe: AnyRecipe): Graph => open(recipe, registry, parseRecipe)

/** The recipe of version 1 or 2 that draws a graph's output, when one does. */
/** The styles of a graph's picture that are drawn from the photo itself, which text and SVG can be made of. */
export const photoLooks = (graph: Graph, has?: (picture: string) => boolean): Recipe[] =>
  stepsOf(compile(graph, registry, parseRecipe, has).out).flatMap((step) => (step.kind === 'look' && !step.from ? [step.recipe] : []))

export const recipeOf = (graph: Graph, has?: (picture: string) => boolean): AnyRecipe | undefined =>
  said(graph, registry, parseRecipe, has)

/** A recipe of either version, or a graph that draws one picture. Throws where the input is none. */
export function parsePicturable(input: unknown): Picturable {
  if (!isGraph(input)) return parsePicture(input)
  const graph = parseGraph(input)
  compile(graph, registry, parseRecipe)
  return graph
}

/** The recipes of the styles in a picture. */
export const stylesIn = (picture: Picturable): Recipe[] =>
  isGraph(picture) ? looksOf(compile(picture, registry, parseRecipe).out) : looksIn(picture)
