import { parsePicture } from '../../effects'
import { isMerged, type AnyRecipe } from '../../engine'

const prefix = '#look='
/** Longer than any recipe makes it, painted masks included, so that nothing else is read. */
const longest = 250_000

const encode = (text: string) =>
  btoa(String.fromCharCode(...new TextEncoder().encode(text))).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')

const decode = (text: string) =>
  new TextDecoder('utf-8', { fatal: true }).decode(
    Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (character) => character.charCodeAt(0)),
  )

/** An address that opens only on the computer it is served from. */
const local = /^(localhost|127(\.\d+){3}|\[::1\]|.+\.localhost)$/

/** Whether a mask of a merged picture was painted, which a link does not hold. */
export const painted = (picture: AnyRecipe): boolean =>
  isMerged(picture) && picture.nodes.some((node) => node.type === 'merge' && node.mask?.source === 'shape')

/** A picture without its painted masks, whose second inputs then cover all. */
function unpainted(picture: AnyRecipe): AnyRecipe {
  if (!isMerged(picture) || !painted(picture)) return picture
  return {
    ...picture,
    nodes: picture.nodes.map((node) => {
      if (node.type !== 'merge' || node.mask?.source !== 'shape') return node
      const { mask: _, ...rest } = node
      return rest
    }),
  }
}

/**
 * A link to the editor with the recipe in its fragment, which a browser does not send to the server.
 * From the user's own computer it leads to the public editor, and without its address there is no link.
 */
export function shareLink(
  recipe: AnyRecipe,
  { origin, hostname, pathname }: { origin: string; hostname: string; pathname: string },
  publicAddress?: string,
): string | undefined {
  const base = local.test(hostname) ? publicAddress : `${origin}${pathname}`
  return base ? `${base}${prefix}${encode(JSON.stringify(unpainted(recipe)))}` : undefined
}

/** The recipe of a copied look, or of a link pasted in its place. */
export function readLook(text: string): AnyRecipe | 'malformed' {
  // A look's own words may spell out a link's fragment, so a copied look is read as one first.
  const at = text.trimStart().startsWith('{') ? -1 : text.indexOf(prefix)
  if (at >= 0) return readLink(text.slice(at).trim()) ?? 'malformed'
  if (text.length > longest) return 'malformed'
  try {
    return parsePicture(JSON.parse(text))
  } catch {
    return 'malformed'
  }
}

/** The recipe of a link's fragment: `undefined` for a fragment that shares none, `malformed` for one that cannot be read. */
export function readLink(hash: string): AnyRecipe | 'malformed' | undefined {
  if (!hash.startsWith(prefix)) return
  if (hash.length > longest) return 'malformed'
  try {
    return parsePicture(JSON.parse(decode(hash.slice(prefix.length))))
  } catch {
    return 'malformed'
  }
}
