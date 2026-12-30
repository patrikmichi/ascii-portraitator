import { groundOf, type Recipe } from '../../engine'
import { motionOf, motionless, withMotionOf, withRatesOf } from '../motion/recipe'
import { colorFilterId, ordered } from './steps'

/** The settings of the rail, in its order. */
export const sections = ['style', 'layers', 'colors', 'effects', 'animation', 'photo', 'cutout', 'crop'] as const

export type Section = (typeof sections)[number]

/** The parts of a recipe each section sets. Cutout and crop belong to the photo, not to the look. */
const parts: Record<Section, readonly (keyof Recipe)[]> = {
  style: ['style', 'font', 'intensity', 'blend', 'styleOpacity'],
  // The background, which is all of the layers that a look sets, with the color under it.
  layers: ['backdrop', 'backdropSoftness', 'backdropOpacity', 'backdropColor', 'backdropGradient', 'backdropPicture'],
  colors: ['color'],
  effects: [],
  animation: [],
  photo: ['adjust', 'faceDetail'],
  cutout: [],
  crop: [],
}

/** The part of `post` a section sets: the color filter for the colors, every other effect for the effects. */
const steps = (section: 'colors' | 'effects', recipe: Recipe) =>
  recipe.post.filter((step) => (step.id === colorFilterId) === (section === 'colors'))

/** Gives a section back the settings of the look, or nothing when none of them differ from it. */
export function sectionReset(section: Section, recipe: Recipe, own: Recipe): ((now: Recipe) => Recipe) | undefined {
  if (section === 'animation') return motionOf(recipe) === motionOf(own) ? undefined : (now) => withMotionOf(now, own)
  // The speeds are the animation's to set and to reset, whichever section its effect or style is in.
  const [quiet, quietOwn] = [motionless(recipe), motionless(own)]
  const keys = parts[section]
  const post = section === 'colors' || section === 'effects' ? section : undefined
  const same = (one: unknown, other: unknown) => JSON.stringify(one) === JSON.stringify(other)
  // The color under the backdrops can be kept apart from the bottom layer's or be it, so the one in
  // effect counts. Without one kept apart on either side, it is the Colors section's to reset.
  const ground = section === 'layers' && (recipe.ground ?? own.ground) !== undefined && groundOf(recipe) !== groundOf(own)
  if (keys.every((key) => same(quiet[key], quietOwn[key])) && !ground && (!post || same(steps(post, quiet), steps(post, quietOwn)))) return
  return (now) =>
    withRatesOf(
      {
        ...now,
        ...Object.fromEntries(keys.map((key) => [key, own[key]])),
        ...(ground && { ground: groundOf(own) }),
        ...(post && { post: ordered([...steps(post, own), ...steps(post === 'colors' ? 'effects' : 'colors', now)]) }),
      },
      now,
    )
}
