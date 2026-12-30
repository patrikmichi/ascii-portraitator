import { parseRecipe } from '../../../src/effects'
import { describe, expect, it } from 'vitest'
import { fileName, unavailable } from '../../../src/editor/export/formats'

const styled = (id: string, params: object) => parseRecipe({ version: 1, style: { id, params } })

describe('export formats', () => {
  it('offer text and SVG for styles made of characters alone', () => {
    expect(unavailable('text', styled('braille', {}), {})).toBeUndefined()
    expect(unavailable('svg', styled('ascii', {}), {})).toBeUndefined()
    expect(unavailable('text', styled('halftone', {}), {})).toBe('Text and SVG are available for ASCII, block and Braille styles.')
    expect(unavailable('svg', styled('halftone', {}), {})).toBe('Text and SVG are available for ASCII, block and Braille styles.')
    expect(unavailable('png', styled('halftone', {}), {})).toBeUndefined()
  })

  it('offer a typewriter look as text only when no letter is typed over another', () => {
    expect(unavailable('text', styled('typewriter', { strikes: 1 }), {})).toBeUndefined()
    expect(unavailable('text', styled('typewriter', { strikes: 3 }), {})).toMatch('Set Strikes to 1')
  })

  it('name the file after the photo and the style', () => {
    expect(fileName('my.holiday.jpg', 'dither', 'jpg')).toBe('my.holiday-dither.jpg')
    expect(fileName('portrait', 'ascii', 'text')).toBe('portrait-ascii.txt')
    expect(fileName('.hidden', 'ascii', 'grid')).toBe('.hidden-grid.png')
  })
})

it('numbers the files of several branches', () => {
  expect(fileName('me.jpg', 'ascii', 'png', 2)).toBe('me-ascii-2.png')
  expect(fileName('me.jpg', 'ascii', 'grid', 1)).toBe('me-grid-1.png')
})
