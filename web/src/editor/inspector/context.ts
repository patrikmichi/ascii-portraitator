import type { Recipe } from '../../engine'

/** What every section of the inspector gets. */
export interface SectionProps {
  recipe: Recipe
  /** Whether the photo's subject is cut out, which some settings need. */
  cutout: boolean
  disabled: boolean
  /** `transient` changes are shown at once and become one undo step at the next `commit`. */
  change(update: (recipe: Recipe) => Recipe, transient?: boolean): void
  commit(): void
}
