/**
 * The layers of a recipe as one list from the bottom up. The bottom one is the recipe's own style,
 * whose settings the recipe holds itself, and the others are in `layers`.
 */
import { parseRecipe } from '../../effects'
import { groundOf, layersOf, maxLayers, type Layer, type Recipe } from '../../engine'
import { contrastProblem, type Tones } from '../background/contrast'
import { styleById } from '../catalog'

/** How many layers a picture can have. */
export const mostLayers = maxLayers + 1

export const stackOf = (recipe: Recipe): Layer[] => layersOf(recipe, {}).map((status) => status.layer)

/**
 * What each layer is called, from the bottom up: its name, else its style, numbered where more
 * than one is called by the same style.
 */
export function titles(stack: readonly Layer[]): string[] {
  const seen = new Map<string, number>()
  return stack.map(({ name, style }) => {
    if (name) return name
    const { label } = styleById(style.id)
    const nth = (seen.get(label) ?? 0) + 1
    seen.set(label, nth)
    return nth > 1 ? `${label} ${nth}` : label
  })
}

/** The recipe with these layers, over `ground` where one of them is to stay what it is. */
function withLayers(recipe: Recipe, [bottom, ...above]: readonly Layer[], ground: string | undefined): Recipe {
  const { style, font, intensity, color, area, opacity, blend, hidden, name } = bottom!
  return parseRecipe({
    ...recipe,
    style,
    font,
    intensity,
    color,
    area,
    styleOpacity: opacity,
    blend,
    hidden,
    name,
    layers: above,
    ground,
  })
}

/** What is under the backdrops stays, whichever layer is now the bottom. */
const rearranged = (recipe: Recipe, layers: readonly Layer[]) => withLayers(recipe, layers, groundOf(recipe))

/** The recipe with the layers of a look that has its own, which bring their ground. */
export const withStack = (recipe: Recipe, look: Recipe): Recipe => withLayers(recipe, stackOf(look), look.ground)

export function moved(recipe: Recipe, from: number, to: number): Recipe {
  const stack = stackOf(recipe)
  if (from === to || !stack[from] || !stack[to]) return recipe
  stack.splice(to, 0, ...stack.splice(from, 1))
  return rearranged(recipe, stack)
}

/** Without a layer; the last one stays. */
export function removed(recipe: Recipe, index: number): Recipe {
  const stack = stackOf(recipe)
  return stack.length > 1 ? rearranged(recipe, stack.toSpliced(index, 1)) : recipe
}

/** With a layer on top, or the recipe as it is when it is full. */
export function added(recipe: Recipe, layer: Layer, at = stackOf(recipe).length): Recipe {
  const stack = stackOf(recipe)
  return stack.length < mostLayers ? rearranged(recipe, stack.toSpliced(at, 0, layer)) : recipe
}

export const duplicated = (recipe: Recipe, index: number): Recipe => added(recipe, stackOf(recipe)[index]!, index + 1)

export const renamed = (recipe: Recipe, index: number, name: string): Recipe =>
  rearranged(
    recipe,
    stackOf(recipe).map((layer, i) => {
      if (i !== index) return layer
      const { name: _, ...rest } = layer
      return name ? { ...rest, name } : rest
    }),
  )

export const setLayer = (recipe: Recipe, index: number, part: Partial<Pick<Layer, 'area' | 'hidden'>>): Recipe =>
  rearranged(
    recipe,
    stackOf(recipe).map((layer, i) => (i === index ? { ...layer, ...part } : layer)),
  )

/** The settings a layer takes from a look. */
export const looked = ({ style, font, intensity, color }: Pick<Recipe, 'style' | 'font' | 'intensity' | 'color'>) => ({ style, font, intensity, color })

/**
 * A new layer as a look draws it. Over a single layer of a cutout it starts behind the subject,
 * where the first try already shows.
 */
export function nextLayer(recipe: Recipe, look: Recipe, cutout: boolean): Layer {
  const area = cutout && stackOf(recipe).length === 1 ? 'background' : 'subject'
  return { ...looked(look), area, opacity: 1, blend: 'normal', hidden: false }
}

/**
 * One layer as the recipe's own settings, which is how a section that knows nothing of layers
 * reads it. Everything that goes for the whole picture stays.
 */
export function viewOf(recipe: Recipe, index: number): Recipe {
  if (!index) return recipe
  const { opacity, blend, style, font, intensity, color } = stackOf(recipe)[index]!
  return { ...recipe, style, font, intensity, color, styleOpacity: opacity, blend }
}

/** A change made to the view of a layer, written to that layer. */
export function within(recipe: Recipe, index: number, update: (view: Recipe) => Recipe): Recipe {
  const next = update(viewOf(recipe, index))
  if (!index) {
    // A background color chosen anew is meant to be seen.
    if (next.color.background === recipe.color.background) return next
    const { ground: _, ...rest } = next
    return rest
  }
  const { style, font, intensity, color, styleOpacity: opacity, blend } = next
  const layers = recipe.layers!.map((layer, i) => (i === index - 1 ? { ...layer, style, font, intensity, color, opacity, blend } : layer))
  // What is not the layer's own goes for the whole picture.
  // What is under the backdrops is the document's: a view can lose it by matching its own color.
  const { ground: _, ...whole } = next
  return {
    ...whole,
    ...(recipe.ground !== undefined && { ground: recipe.ground }),
    style: recipe.style,
    font: recipe.font,
    intensity: recipe.intensity,
    color: recipe.color,
    styleOpacity: recipe.styleOpacity,
    blend: recipe.blend,
    layers,
  }
}

/** A look's style and colors on one layer, the rest of the picture as it is. */
export function withLook(recipe: Recipe, index: number, look: Recipe): Recipe {
  const next = within(recipe, index, (view) => ({ ...view, ...looked(look) }))
  if (index) return next
  // The ground lies behind every layer, so the look of one leaves it.
  const { ground: _, ...rest } = next
  const ground = groundOf(recipe)
  return ground === rest.color.background ? rest : { ...rest, ground }
}

/**
 * Whether the artwork is hard to make out, judged by the lowest layer that is drawn, with the
 * change to that layer that makes it clear when there is one.
 */
export function drawnProblem(recipe: Recipe, tones: Tones, masked: boolean): { layer: number; fix?: (now: Recipe) => Recipe } | undefined {
  const drawn = layersOf(recipe, { mask: masked ? true : undefined }).find((each) => !each.omitted)
  if (!drawn) return
  const { index } = drawn
  // The layer as it lies on the background, which is not of its own color where it is above.
  const judged = (now: Recipe): Recipe => (index ? { ...viewOf(now, index), ground: groundOf(now) } : now)
  const problem = contrastProblem(judged(recipe), tones)
  if (!problem) return
  const { fix } = problem
  if (!fix) return { layer: index }
  return {
    layer: index,
    fix: index
      ? (now) => {
          const before = judged(now)
          const fixed = fix(before)
          const next = within(now, index, () => fixed)
          return fixed.ground === before.ground ? next : { ...next, ground: fixed.ground! }
        }
      : fix,
  }
}
