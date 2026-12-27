import { parseRecipe } from '../../effects'
import type { Recipe } from '../../engine'

const prefix = '#look='
/** Longer than any recipe makes it, so that nothing else is read. */
const longest = 20_000

const encode = (text: string) =>
  btoa(String.fromCharCode(...new TextEncoder().encode(text))).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')

const decode = (text: string) =>
  new TextDecoder('utf-8', { fatal: true }).decode(
    Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (character) => character.charCodeAt(0)),
  )

/** A link to the editor with the recipe in its fragment, which a browser does not send to the server. */
export function shareLink(recipe: Recipe, { origin, pathname }: { origin: string; pathname: string }): string {
  return `${origin}${pathname}${prefix}${encode(JSON.stringify(recipe))}`
}

/** The recipe of a link's fragment: `undefined` for a fragment that shares none, `malformed` for one that cannot be read. */
export function readLink(hash: string): Recipe | 'malformed' | undefined {
  if (!hash.startsWith(prefix)) return
  if (hash.length > longest) return 'malformed'
  try {
    return parseRecipe(JSON.parse(decode(hash.slice(prefix.length))))
  } catch {
    return 'malformed'
  }
}
