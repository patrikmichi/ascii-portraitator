/**
 * A node's settings as a recipe, which is what Studio's settings read and change. What is changed
 * is read back into the node.
 */
import { parseRecipe } from '../../effects'
import type { NodeOf, Recipe } from '../../engine'

const blank = () => parseRecipe({ version: 1, style: { id: 'ascii' }, adjust: { auto: false } })

/** The fields of a style node that a recipe holds, without what has nodes of its own. */
function fieldsOf({ version: _, adjust: __, faceDetail: ___, post: ____, texts: _____, motion: ______, ...fields }: Recipe) {
  return fields
}

export const styleRecipe = ({ id: _, type: __, input: ___, motion: ____, seconds: _____, ...fields }: NodeOf<'style'>): Recipe => ({ ...blank(), ...fields })

export const styleOf = (recipe: Recipe) => fieldsOf(recipe)

/** A style's own settings in these colors. */
export const styleFields = (style: string, color?: Recipe['color']) => fieldsOf(parseRecipe({ version: 1, style: { id: style }, ...(color && { color }) }))

export const adjustRecipe = ({ adjust, faceDetail }: NodeOf<'adjust'>): Recipe => ({ ...blank(), adjust, faceDetail })

export const effectRecipe = ({ effect, scope, params }: NodeOf<'effect'>): Recipe => ({ ...blank(), post: [{ id: effect, scope, params }] })

export const textRecipe = ({ text }: NodeOf<'text'>): Recipe => ({ ...blank(), texts: [text] })
