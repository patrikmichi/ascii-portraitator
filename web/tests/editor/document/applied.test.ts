/** A look picked in Studio on a canvas that says more than one: the chosen style's node takes it. */
import { expect, test } from 'vitest'
import { examples } from '../../../src/editor/canvas/starters'
import { lookDoc } from '../../../src/editor/catalog'
import { chainOf, chosenStyle } from '../../../src/editor/document/lens'
import { openedDoc, reduce, start } from '../../../src/editor/history'
import { looks } from '../../../src/looks'

const onStyle = openedDoc('Example', examples.find(({ name }) => name === 'A style on a style')!.graph(undefined))

test.each(looks.map((look) => [look.id, look] as const))('%s is said by the chosen node and its effects, and the style over it stays', (_, look) => {
  const { present } = reduce(start(onStyle), { type: 'apply', doc: lookDoc(look) })
  const { graph, chosen } = present.canvas!
  expect(chosenStyle(graph, chosen)).toBe('first')
  // The photo's development is one for all the styles, which stays as it was.
  const { adjust, faceDetail } = onStyle.recipe
  expect(chainOf(graph, 'first')!.recipe).toEqual({ ...look.recipe, adjust, faceDetail })
  expect(graph.nodes.find(({ id }) => id === 'second')).toMatchObject({ style: { id: 'ascii' } })
  expect(chainOf(graph, 'second')!.tail).toEqual([])
  expect(graph.output).toBe('second')
})
