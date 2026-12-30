import type { AnyRecipe } from '../engine'
import { parsePicture } from '../effects'

export interface Preset {
  id: string
  name: string
  recipe: AnyRecipe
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
      return [{ id, name, recipe: parsePicture(recipe) }]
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

const favoritesKey = 'portraitator-favorites'

/** The ids of the starred looks. */
export function loadFavorites(): string[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(favoritesKey) ?? '[]')
    return Array.isArray(stored) ? stored.filter((id) => typeof id === 'string') : []
  } catch {
    return []
  }
}

export function storeFavorites(ids: readonly string[]): boolean {
  try {
    localStorage.setItem(favoritesKey, JSON.stringify(ids))
    return true
  } catch {
    return false
  }
}

const collapsedKey = 'portraitator-looks'

/** Whether the looks were left collapsed. */
export function loadCollapsed(): boolean {
  try {
    return localStorage.getItem(collapsedKey) === 'collapsed'
  } catch {
    return false
  }
}

export function storeCollapsed(collapsed: boolean): void {
  try {
    localStorage.setItem(collapsedKey, collapsed ? 'collapsed' : 'open')
  } catch (error) {
    console.warn('The browser could not keep the choice', error)
  }
}

const recentKey = 'portraitator-colors'

/** The colors last chosen in a picker, newest first. */
export function loadRecent(): string[] {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(recentKey) ?? '[]')
    return Array.isArray(kept) ? kept.filter((each) => typeof each === 'string' && /^#[0-9A-F]{6}$/.test(each)) : []
  } catch {
    return []
  }
}

export function storeRecent(colors: readonly string[]): void {
  try {
    localStorage.setItem(recentKey, JSON.stringify(colors))
  } catch (error) {
    console.warn('The browser could not keep the color', error)
  }
}
