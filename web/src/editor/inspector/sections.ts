import type { Recipe } from '../../engine'
import { colorFilterId, ordered } from './steps'

/** The settings of the rail, in its order. */
export const sections = ['style', 'layers', 'colors', 'effects', 'photo', 'cutout', 'crop'] as const

export type Section = (typeof sections)[number]

/** The parts of a recipe each section sets. Cutout and crop belong to the photo, not to the look. */
const parts: Record<Section, readonly (keyof Recipe)[]> = {
  style: ['style', 'font', 'intensity', 'blend', 'styleOpacity'],
  // The background, which is all of the layers that a look sets.
  layers: ['ground', 'backdrop', 'backdropSoftness', 'backdropOpacity', 'backdropColor', 'backdropGradient', 'backdropPicture'],
  colors: ['color'],
  effects: [],
  photo: ['adjust', 'faceDetail'],
  cutout: [],
  crop: [],
}

/** The part of `post` a section sets: the color filter for the colors, every other effect for the effects. */
const steps = (section: 'colors' | 'effects', recipe: Recipe) =>
  recipe.post.filter((step) => (step.id === colorFilterId) === (section === 'colors'))

/** Gives a section back the settings of the look, or nothing when none of them differ from it. */
export function sectionReset(section: Section, recipe: Recipe, own: Recipe): ((now: Recipe) => Recipe) | undefined {
  const keys = parts[section]
  const post = section === 'colors' || section === 'effects' ? section : undefined
  const same = (one: unknown, other: unknown) => JSON.stringify(one) === JSON.stringify(other)
  if (keys.every((key) => same(recipe[key], own[key])) && (!post || same(steps(post, recipe), steps(post, own)))) return
  return (now) => ({
    ...now,
    ...Object.fromEntries(keys.map((key) => [key, own[key]])),
    ...(post && { post: ordered([...steps(post, own), ...steps(post === 'colors' ? 'effects' : 'colors', now)]) }),
  })
}
