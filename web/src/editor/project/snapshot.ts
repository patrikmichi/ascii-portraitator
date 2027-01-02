import type { Bitmap, Recipe, Turn } from '../../engine'
import type { Mask } from '../../masking/types'
import { foundMask } from '../cutout/mask'
import type { CutResult } from '../cutout/useCutout'
import type { Frame } from '../frame/crop'
import type { Project } from './file'

/** What a project saves. The mask goes with it whether or not the cutout is switched on. */
export const snapshot = (
  name: string,
  cutout: { on: boolean; kept: CutResult | undefined },
  /** The kept mask with what was brushed over it, if anything was. */
  brushed: Mask | undefined,
  frame: Frame | undefined,
  recipe: Recipe,
  turn?: Turn,
  picture?: Bitmap,
  nodes?: Pick<Project, 'positions' | 'bypassed' | 'canvas' | 'marks' | 'pictures'>,
): Project => ({ name, mask: brushed ?? foundMask(cutout.kept), cutout: cutout.on, frame, recipe, turn, picture, ...nodes })
