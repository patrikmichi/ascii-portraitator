import type { PostEffect } from '../../engine'
import { bloom } from './bloom'
import { chromaticAberration } from './chromaticAberration'
import { colorFilter } from './colorFilter'
import { crt } from './crt'
import { curves } from './curves'
import { dropShadow } from './dropShadow'
import { duotone } from './duotone'
import { dustScratches } from './dustScratches'
import { echo } from './echo'
import { flutedGlass } from './flutedGlass'
import { glitch } from './glitch'
import { grain } from './grain'
import { halftoneOverlay } from './halftoneOverlay'
import { heatMap } from './heatMap'
import { hologram } from './hologram'
import { kaleidoscope } from './kaleidoscope'
import { lensDistortion } from './lensDistortion'
import { levels } from './levels'
import { lightLeak } from './lightLeak'
import { lightStreaks } from './lightStreaks'
import { liquid } from './liquid'
import { outline } from './outline'
import { paperTexture } from './paperTexture'
import { pixelSort } from './pixelSort'
import { pixelate } from './pixelate'
import { posterize } from './posterize'
import { tiltBlur } from './tiltBlur'
import { vhs } from './vhs'
import { vignette } from './vignette'
import { wave } from './wave'
import { zoomBlur } from './zoomBlur'

export { colorFilterPresets } from './colorFilter'
export { curvesPresets } from './curves'

/**
 * In the order they apply: what is part of the artwork, then the lens and screen, then the film
 * and paper. Grading follows the effects that remap the artwork's colors and comes before what
 * is drawn on it in colors of its own, so an outline or a shadow keeps the color picked for it.
 */
export const post: PostEffect[] = [
  pixelate,
  posterize,
  duotone,
  heatMap,
  colorFilter,
  levels,
  curves,
  pixelSort,
  halftoneOverlay,
  dropShadow,
  outline,
  echo,
  bloom,
  lightStreaks,
  wave,
  liquid,
  flutedGlass,
  kaleidoscope,
  lensDistortion,
  zoomBlur,
  tiltBlur,
  glitch,
  chromaticAberration,
  vhs,
  crt,
  hologram,
  lightLeak,
  vignette,
  grain,
  dustScratches,
  paperTexture,
]
