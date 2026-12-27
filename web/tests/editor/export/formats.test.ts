import { describe, expect, it } from 'vitest'
import { fileName, unavailable } from '../../../src/editor/export/formats'

describe('export formats', () => {
  it('offer text and SVG for styles made of characters alone', () => {
    expect(unavailable('text', { id: 'braille', params: {} })).toBeUndefined()
    expect(unavailable('svg', { id: 'ascii', params: {} })).toBeUndefined()
    expect(unavailable('text', { id: 'halftone', params: {} })).toBe('Text and SVG are available for ASCII, block and Braille styles.')
    expect(unavailable('svg', { id: 'halftone', params: {} })).toBe('Text and SVG are available for ASCII, block and Braille styles.')
    expect(unavailable('png', { id: 'halftone', params: {} })).toBeUndefined()
  })

  it('offer a typewriter look as text only when no letter is typed over another', () => {
    expect(unavailable('text', { id: 'typewriter', params: { strikes: 1 } })).toBeUndefined()
    expect(unavailable('text', { id: 'typewriter', params: { strikes: 3 } })).toMatch('Set Strikes to 1')
  })

  it('name the file after the photo and the style', () => {
    expect(fileName('my.holiday.jpg', 'dither', 'jpg')).toBe('my.holiday-dither.jpg')
    expect(fileName('portrait', 'ascii', 'text')).toBe('portrait-ascii.txt')
    expect(fileName('.hidden', 'ascii', 'grid')).toBe('.hidden-grid.png')
  })
})
