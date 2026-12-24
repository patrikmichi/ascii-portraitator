import type { Recipe } from '../engine'
import { parseRecipe } from '../effects'

export interface Preset {
  id: string
  name: string
  recipe: Recipe
}

const key = 'portraitator-presets'

/** The saved presets. One that no longer passes validation is left out. */
export function loadPresets(): Preset[] {
  let stored: unknown
  try {
    stored = JSON.parse(localStorage.getItem(key) ?? '[]')
  } catch {
    return []
  }
  if (!Array.isArray(stored)) return []
  return stored.flatMap((entry: unknown) => {
    const { id, name, recipe } = (entry ?? {}) as Record<string, unknown>
    if (typeof id !== 'string' || typeof name !== 'string') return []
    try {
      return [{ id, name, recipe: parseRecipe(recipe) }]
    } catch {
      return []
    }
  })
}

/** False when the browser keeps nothing, for example when its storage is full. */
export function storePresets(presets: readonly Preset[]): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(presets))
    return true
  } catch {
    return false
  }
}
