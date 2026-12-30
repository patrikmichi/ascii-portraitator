import type { PostStep, Recipe } from '../../engine'

/** What every section of the inspector gets. */
export interface SectionProps {
  recipe: Recipe
  /** Whether the photo's subject is cut out, which some settings need. */
  cutout: boolean
  disabled: boolean
  /** The effects switched off, which come back with the settings they had. */
  bypassed?: readonly PostStep[] | undefined
  /** `transient` changes are shown at once and become one undo step at the next `commit`. */
  change(update: (recipe: Recipe) => Recipe, transient?: boolean): void
  commit(): void
}
