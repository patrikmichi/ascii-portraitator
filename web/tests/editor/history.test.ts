import { expect, it } from 'vitest'
import { initialDoc } from '../../src/editor/catalog'
import { committed, reduce, start, type Action, type History } from '../../src/editor/history'

const after = (...actions: Action[]): History => actions.reduce(reduce, start(initialDoc))

const faceDetail = (value: number, transient?: boolean): Action => ({
  type: 'edit',
  update: (recipe) => ({ ...recipe, faceDetail: value }),
  transient,
})

it('makes the changes of one drag a single step', () => {
  const dragging = after(faceDetail(0.6, true), faceDetail(0.7, true), faceDetail(0.8, true))
  expect(dragging.present.recipe.faceDetail).toBe(0.8)
  expect(committed(dragging)).toBe(initialDoc)

  const dropped = reduce(dragging, { type: 'commit' })
  expect(dropped.past).toHaveLength(1)
  const undone = reduce(dropped, { type: 'undo' })
  expect(undone.present.recipe.faceDetail).toBe(initialDoc.recipe.faceDetail)
  expect(undone.past).toHaveLength(0)
  expect(reduce(undone, { type: 'redo' }).present.recipe.faceDetail).toBe(0.8)
})

it('adds no step when a drag ends where it began, or a choice changes nothing', () => {
  const there = after(faceDetail(0.9, true), faceDetail(initialDoc.recipe.faceDetail, true), { type: 'commit' })
  expect(there.past).toHaveLength(0)
  expect(after({ type: 'apply', doc: initialDoc }).past).toHaveLength(0)
})

it('keeps a change still being made when undoing', () => {
  const history = after(faceDetail(0.6), faceDetail(0.9, true), { type: 'undo' })
  expect(history.present.recipe.faceDetail).toBe(0.6)
  expect(reduce(history, { type: 'redo' }).present.recipe.faceDetail).toBe(0.9)
})

it('drops what was undone once something else changes', () => {
  const history = after(faceDetail(0.6), { type: 'undo' }, faceDetail(0.7))
  expect(history.future).toHaveLength(0)
  expect(history.past).toHaveLength(1)
})
