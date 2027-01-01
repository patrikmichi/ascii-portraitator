import { expect, test } from 'vitest'
import { recipeOf } from '../../../src/effects'
import { examples, paper } from '../../../src/editor/canvas/starters'

test.each(examples)('$name draws with nothing missing', (example) => {
  const graph = example.graph(example.needsPaper ? 'paper' : undefined)
  expect(() => recipeOf(graph, () => true)).not.toThrow()
})

test('the paper is the same at every call, and opaque', () => {
  const { data } = paper(64)
  expect(data).toEqual(paper(64).data)
  expect(data.every((value, i) => i % 4 !== 3 || value === 255)).toBe(true)
})
