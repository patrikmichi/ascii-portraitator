import type { Recipe } from '../../engine'

/** The settings of the rail, in its order. */
export const sections = ['style', 'colors', 'effects', 'photo', 'cutout', 'crop'] as const

export type Section = (typeof sections)[number]

/** The parts of a recipe each section sets. Cutout and crop belong to the photo, not to the look. */
const parts: Record<Section, readonly (keyof Recipe)[]> = {
  style: ['style', 'font', 'intensity', 'backdrop', 'backdropSoftness', 'backdropOpacity', 'blend', 'styleOpacity'],
  colors: ['color'],
  effects: ['post'],
  photo: ['adjust', 'faceDetail'],
  cutout: [],
  crop: [],
}

/** Gives a section back the settings of the look, or nothing when none of them differ from it. */
export function sectionReset(section: Section, recipe: Recipe, own: Recipe): ((now: Recipe) => Recipe) | undefined {
  const keys = parts[section]
  if (keys.every((key) => JSON.stringify(recipe[key]) === JSON.stringify(own[key]))) return
  return (now) => ({ ...now, ...Object.fromEntries(keys.map((key) => [key, own[key]])) })
}
