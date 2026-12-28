import { describe, expect, it } from 'vitest'
import { readLink, readLook, shareLink } from '../../../src/editor/project/share'
import { parseRecipe } from '../../../src/effects'

const where = { origin: 'https://example.test', hostname: 'example.test', pathname: '/studio/' }
const fragment = (link: string) => link.slice(link.indexOf('#'))
const encoded = (value: unknown) => `#look=${Buffer.from(JSON.stringify(value)).toString('base64url')}`

describe('share links', () => {
  const recipe = parseRecipe({ version: 1, style: { id: 'word-fill', params: { words: 'čau 你好' } } })

  it('carry the whole recipe in the fragment', () => {
    const link = shareLink(recipe, where)!
    expect(link).toMatch(/^https:\/\/example\.test\/studio\/#look=[\w-]+$/)
    expect(readLink(fragment(link))).toEqual(recipe)
  })

  it('lead from the own computer to the public editor, or are not offered', () => {
    for (const hostname of ['localhost', '127.0.0.1', '[::1]', 'app.host.localhost']) {
      const here = { origin: `http://${hostname}:4800`, hostname, pathname: '/' }
      expect(shareLink(recipe, here), hostname).toBeUndefined()
      expect(shareLink(recipe, here, 'https://example.test/studio/'), hostname).toBe(shareLink(recipe, where))
    }
  })

  it('can be replaced by the text of the look, or be pasted where the text goes', () => {
    expect(readLook(JSON.stringify(recipe))).toEqual(recipe)
    expect(readLook(` ${shareLink(recipe, where)} `)).toEqual(recipe)
    expect(readLook('a look')).toBe('malformed')
  })

  it('are told apart from other fragments', () => {
    expect(readLink('')).toBeUndefined()
    expect(readLink('#settings')).toBeUndefined()
  })

  it('are refused when they cannot be read or hold no valid recipe', () => {
    const link = fragment(shareLink(recipe, where)!)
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

it('reads a copied look whose own text holds a link fragment', () => {
  const recipe = parseRecipe({ version: 1, style: { id: 'word-fill', params: { words: 'see #look=abc' } } })
  expect(readLook(JSON.stringify(recipe))).toEqual(recipe)
})
