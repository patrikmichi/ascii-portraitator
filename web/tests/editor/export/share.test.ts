import { describe, expect, it } from 'vitest'
import { readLink, shareLink } from '../../../src/editor/project/share'
import { parseRecipe } from '../../../src/effects'

const where = { origin: 'https://example.test', pathname: '/studio/' }
const fragment = (link: string) => link.slice(link.indexOf('#'))
const encoded = (value: unknown) => `#look=${Buffer.from(JSON.stringify(value)).toString('base64url')}`

describe('share links', () => {
  const recipe = parseRecipe({ version: 1, style: { id: 'word-fill', params: { words: 'čau 你好' } } })

  it('carry the whole recipe in the fragment', () => {
    const link = shareLink(recipe, where)
    expect(link).toMatch(/^https:\/\/example\.test\/studio\/#look=[\w-]+$/)
    expect(readLink(fragment(link))).toEqual(recipe)
  })

  it('are told apart from other fragments', () => {
    expect(readLink('')).toBeUndefined()
    expect(readLink('#settings')).toBeUndefined()
  })

  it('are refused when they cannot be read or hold no valid recipe', () => {
    const link = fragment(shareLink(recipe, where))
    for (const bad of [
      '#look=',
      '#look=***',
      link.slice(0, -20),
      encoded({ version: 1, style: { id: 'none' } }),
      encoded({ ...recipe, photo: 'data:' }),
      `#look=${'a'.repeat(30_000)}`,
    ]) {
      expect(readLink(bad), bad.slice(0, 40)).toBe('malformed')
    }
  })
})
