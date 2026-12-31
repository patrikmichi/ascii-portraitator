/** What the document draws. */
import type { AnyRecipe } from '../../engine'
import { shownPicture } from '../flow/merges'
import type { Doc } from '../history'
import { viewOf } from './state'

export const pictureOfDoc = (doc: Doc): AnyRecipe => shownPicture({ recipe: doc.recipe, branches: viewOf(doc)?.branches })
