import { parseGraph, parseRecipe } from '../../../src/effects'
import { describe, expect, it } from 'vitest'
import { fileName, unavailable, writtenLook } from '../../../src/editor/export/formats'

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

const graph = (first: string, second: string) =>
  parseGraph({
    version: 3,
    nodes: [
      { id: 'photo', type: 'photo' },
      { id: 'a', type: 'style', input: 'photo', style: { id: first } },
      { id: 'b', type: 'style', input: 'a', style: { id: second } },
    ],
    output: 'b',
  })

test('SVG and text hold the style drawn from the photo, where it has that form', () => {
  expect(unavailable('svg', graph('ascii', 'mosaic'), {})).toBeUndefined()
  expect(writtenLook('text', graph('ascii', 'mosaic'), {})?.style.id).toBe('ascii')
})

test('a canvas without such a style has neither, and no style grid', () => {
  const none = graph('mosaic', 'ascii')
  expect(unavailable('svg', none, {})).toBe('No style drawn from the photo on this canvas has an SVG form.')
  expect(unavailable('text', none, {})).toBe('No style drawn from the photo on this canvas has a text form.')
  expect(unavailable('grid', none, {})).toContain('one look')
  expect(unavailable('png', none, {})).toBeUndefined()
})
