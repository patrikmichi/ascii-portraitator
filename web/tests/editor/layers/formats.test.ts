import { expect, it } from 'vitest'
import { parseRecipe } from '../../../src/effects'
import { unavailable } from '../../../src/editor/export/formats'

const recipe = (changes: object) => parseRecipe({ version: 1, style: { id: 'halftone' }, ...changes })
const braille = { style: { id: 'braille' } }

it('offers text where any drawn layer is text, and SVG where every drawn layer is', () => {
  const over = recipe({ layers: [braille] })
  expect(unavailable('text', over, {})).toBeUndefined()
  expect(unavailable('svg', over, {})).toBe('Halftone dots (layer 1) has no SVG form.')
  expect(unavailable('svg', recipe({ hidden: true, layers: [braille] }), {})).toBeUndefined()
  expect(unavailable('text', recipe({ layers: [{ ...braille, hidden: true }] }), {})).toBe('No drawn layer has a text form.')
  // Without a cutout a background layer is not drawn.
  expect(unavailable('text', recipe({ layers: [{ ...braille, area: 'background' }] }), {})).toBe('No drawn layer has a text form.')
  expect(unavailable('png', over, {})).toBeUndefined()
})

it('says of a single style what it can be written as', () => {
  expect(unavailable('svg', recipe({}), {})).toBe('Text and SVG are available for ASCII, block and Braille styles.')
  expect(unavailable('text', recipe({ style: { id: 'typewriter', params: { strikes: 2 } } }), {})).toContain('Strikes')
})
