/** The looks and merges that saved forms hold, checked as they are read. */
import { expect, test } from 'vitest'
import { parseRecipe } from '../../../src/effects'
import { readBranches } from '../../../src/editor/document/old'
import { savedBranches } from './saved-forms'

const recipe = (style: string, extra: object = {}) => parseRecipe({ version: 1, style: { id: style }, ...extra })
const source = () => ({ kind: 'look' as const, id: 'one' })
const merge = (inputs: [number, number]) => ({ inputs, blend: 'normal', opacity: 1, post: [], seed: 1 })

test('branches and their merges are read back as they were saved', () => {
  const saved = { branches: [recipe('ascii'), recipe('dither')], selected: 1, merges: [merge([1, 2])], output: 3 }
  expect(savedBranches(readBranches(saved, source))).toMatchObject({ selected: 1, output: 3, merges: [{ inputs: [1, 2] }] })
})

test.each([
  { branches: [], selected: 0 },
  { branches: Array.from({ length: 5 }, () => recipe('ascii')), selected: 0 },
  { branches: [recipe('ascii')], selected: 1 },
  { branches: Object.assign(new Array(2), { 0: recipe('ascii') }), selected: 0 },
  { branches: [recipe('ascii')], selected: '0' },
  { branches: [{ version: 1, style: { id: 'none' } }], selected: 0 },
  {},
  { branches: [recipe('ascii'), recipe('dither')], selected: 0, merges: [merge([1, 1])] },
  { branches: [recipe('ascii'), recipe('dither')], selected: 0, merges: [merge([1, 9])] },
  { branches: [recipe('ascii'), recipe('dither')], selected: 0, merges: [merge([1, 4]), merge([2, 3])] },
  { branches: [recipe('ascii')], selected: 0, merges: 'none' },
])('are not read from a file that holds something else: %o', (saved) => {
  expect(() => readBranches(saved, source)).toThrow()
})
