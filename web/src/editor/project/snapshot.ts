import type { Bitmap, Recipe, Turn } from '../../engine'
import { editedMask, type Stroke } from '../cutout/mask'
import type { CutResult } from '../cutout/useCutout'
import type { Frame } from '../frame/crop'
import type { Project } from './file'

/** What a project saves. The mask goes with it whether or not the cutout is switched on. */
export const snapshot = (
  name: string,
  cutout: { on: boolean; kept: CutResult | undefined },
  strokes: readonly Stroke[] | undefined,
  frame: Frame | undefined,
  recipe: Recipe,
  turn?: Turn,
  picture?: Bitmap,
): Project => ({ name, mask: editedMask(cutout.kept, strokes), cutout: cutout.on, frame, recipe, turn, picture })
