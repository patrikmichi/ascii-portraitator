/** What SVG and text of a canvas of nodes hold. */
import { expect, test } from 'vitest'
import { parseGraph } from '../../../src/effects'
import { unavailable, writtenLook } from '../../../src/editor/export/formats'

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
