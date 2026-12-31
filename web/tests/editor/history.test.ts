import { expect, it } from 'vitest'
import { initialDoc, lookDoc } from '../../src/editor/catalog'
import { added } from '../../src/editor/flow/branches'
import { committed, openedDoc, reduce, start, type Action, type History } from '../../src/editor/history'
import { looks } from '../../src/looks'
import { viewOf } from '../../src/editor/document/state'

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

const framed = (width: number): Action => ({
  type: 'frame',
  frame: { aspect: 'free', crop: { x: 0, y: 0, width, height: 100 } },
  transient: true,
})

it('keeps the crop as a step of its own before any other change made while it is set', () => {
  const history = after({ type: 'crop' }, framed(50), faceDetail(0.6))
  expect(history.cropping).toBeFalsy()
  expect(history.past).toHaveLength(2)
  const given = reduce(history, { type: 'cancel' })
  expect(given.present.frame?.crop.width).toBe(50)
  const undone = reduce(given, { type: 'undo' })
  expect(undone.present.recipe.faceDetail).toBe(initialDoc.recipe.faceDetail)
  expect(undone.present.frame?.crop.width).toBe(50)
})

it('does not end cropping when a slider lets go, and gives the crop up on cancel', () => {
  const history = after({ type: 'crop' }, framed(50), { type: 'commit' }, framed(40))
  expect(history.cropping).toBe(true)
  const given = reduce(history, { type: 'cancel' })
  expect(given.present.frame).toBeUndefined()
  expect(given.past).toHaveLength(0)
  expect(reduce(history, { type: 'cropped' }).past).toHaveLength(1)
})

it('goes back to what an earlier opened look resets to when a later one is undone', () => {
  const look = (faceDetail: number) => openedDoc('Shared look', { ...initialDoc.recipe, faceDetail })
  const history = after({ type: 'apply', doc: look(0.1) }, { type: 'apply', doc: look(0.2) }, { type: 'undo' })
  expect(history.present.source.opened?.recipe.faceDetail).toBe(0.1)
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

const phosphor = start(lookDoc(looks.find((look) => look.id === 'a-phosphor')!))
const mains = (history: History) => history.present.recipe.post.map(({ params }) => params.strength ?? params.intensity)

it('scales the main setting of every effect from nothing to half again', () => {
  expect(mains(phosphor)).toEqual([0.45, 0.4])
  const none = reduce(phosphor, { type: 'strength', value: 0 })
  expect(mains(none)).toEqual([0, 0])
  const more = reduce(none, { type: 'strength', value: 150 })
  expect(mains(more)).toEqual([0.675, 0.6])
  expect(mains(reduce(more, { type: 'strength', value: 100 }))).toEqual([0.45, 0.4])
  expect(mains(reduce(more, { type: 'undo' }))).toEqual([0, 0])
})

it('makes one step of a drag of the strength and starts over after a change by hand', () => {
  const dragged = [80, 60, 50].reduce(
    (history, value) => reduce(history, { type: 'strength', value, transient: true }),
    phosphor,
  )
  const dropped = reduce(dragged, { type: 'commit' })
  expect(dropped.past).toHaveLength(1)
  expect(dropped.present.strength?.value).toBe(50)

  const kept = reduce(dropped, { type: 'edit', update: (recipe) => ({ ...recipe, faceDetail: 0.9 }) })
  expect(kept.present.strength?.value).toBe(50)
  const changed = reduce(kept, {
    type: 'edit',
    update: (recipe) => ({ ...recipe, post: recipe.post.slice(1) }),
  })
  expect(changed.present.strength).toBeUndefined()
})

const stroke = { erase: true, radius: 2, points: [1, 1] }
const frame = { aspect: '1:1' as const, crop: { x: 0, y: 0, width: 4, height: 4 } }

it('undoes brush strokes and framing, and keeps them when a look is applied', () => {
  const brushed = reduce(phosphor, { type: 'stroke', stroke })
  const framed = [frame, { ...frame, crop: { ...frame.crop, x: 1 } }].reduce(
    (history, next) => reduce(history, { type: 'frame', frame: next, transient: true }),
    brushed,
  )
  const dropped = reduce(framed, { type: 'commit' })
  expect(dropped.past).toHaveLength(2)
  const applied = reduce(dropped, { type: 'apply', doc: lookDoc(looks[1]!) })
  expect(applied.present.strokes).toEqual([stroke])
  expect(applied.present.frame?.crop.x).toBe(1)
  expect(reduce(dropped, { type: 'undo' }).present.frame).toBeUndefined()
})

it('forgets what belonged to the photo before, without leaving steps that change nothing', () => {
  const changed = reduce(phosphor, { type: 'edit', update: (recipe) => ({ ...recipe, faceDetail: 0.9 }) })
  const worked = reduce(reduce(changed, { type: 'stroke', stroke }), { type: 'frame', frame })
  const next = reduce(worked, { type: 'photo' })
  expect([next.present.strokes, next.present.frame]).toEqual([undefined, undefined])
  expect(next.past).toHaveLength(1)
  expect(reduce(next, { type: 'undo' }).present.recipe).toBe(phosphor.present.recipe)
})

it('never paints old strokes over a mask that replaced the one they were made on', () => {
  const brushed: Action = { type: 'stroke', stroke: { erase: true, radius: 4, points: [1, 1] } }
  const replaced = after(faceDetail(0.8), brushed, faceDetail(0.7), { type: 'unbrush' })
  const docs = [...replaced.past, replaced.present]
  expect(docs.map((doc) => doc.strokes)).toEqual(docs.map(() => undefined))
  expect(docs.map((doc) => doc.recipe.faceDetail)).toEqual([initialDoc.recipe.faceDetail, 0.8, 0.7])
})

it('gives up a change that is still being made, and nothing that was made', () => {
  const made = after(faceDetail(0.8))
  const trying = reduce(reduce(made, faceDetail(0.7, true)), faceDetail(0.6, true))
  expect(reduce(trying, { type: 'cancel' })).toMatchObject({ present: { recipe: { faceDetail: 0.8 } }, before: undefined })
  expect(reduce(made, { type: 'cancel' })).toBe(made)
})

it('forgets the brush for a new mask without ending a crop or a drag under way', () => {
  const brushed: Action = { type: 'stroke', stroke: { erase: true, size: 4, points: [[0, 0]] } as never }
  const cropping = after(brushed, { type: 'crop' }, framed(50), { type: 'unbrush' })
  expect(cropping.cropping).toBe(true)
  expect(cropping.present.strokes).toBeUndefined()
  const given = reduce(cropping, { type: 'cancel' })
  expect(given.present.frame).toBeUndefined()
  expect(given.present.strokes).toBeUndefined()
  expect(given.past).toHaveLength(0)

  const dragging = after(brushed, faceDetail(0.6, true), { type: 'unbrush' }, faceDetail(0.7, true), { type: 'commit' })
  expect(dragging.past).toHaveLength(1)
  expect(reduce(dragging, { type: 'undo' }).present.strokes).toBeUndefined()
})

it('takes the look back to how it was made as one step, the crop and the strength with it', () => {
  const { recipe } = initialDoc
  const history = after(faceDetail(0.8), framed(10), { type: 'commit' }, { type: 'reset', recipe })
  expect(history.present).toEqual({ recipe, source: initialDoc.source })
  expect(reduce(history, { type: 'undo' }).present.recipe.faceDetail).toBe(0.8)
  expect(reduce(history, { type: 'undo' }).present.frame).toBeDefined()
})

it('takes the brush strokes back as one step', () => {
  const history = after({ type: 'stroke', stroke: { erase: true, radius: 10, points: [1, 1] } }, { type: 'erase' })
  expect(history.present.strokes).toBeUndefined()
  expect(reduce(history, { type: 'undo' }).present.strokes).toHaveLength(1)
})

it('keeps Effect strength over a color filter, which is none of the effects', () => {
  const full = after({ type: 'edit', update: (recipe) => ({ ...recipe, post: [{ id: 'duotone', scope: 'all', params: { amount: 0.8 } }] }) })
  const filtered = reduce(reduce(full, { type: 'strength', value: 0 }), {
    type: 'edit',
    update: (recipe) => ({ ...recipe, post: [{ id: 'color-filter', scope: 'all', params: { grayscale: 1 } }, ...recipe.post] }),
  })
  expect(filtered.present.strength?.value).toBe(0)
  const back = reduce(filtered, { type: 'strength', value: 100 })
  expect(back.present.recipe.post.find((step) => step.id === 'duotone')!.params.amount).toBe(0.8)
})

it('notes the step that turns the cutout on, and says what the switch is to be on the way back and again', () => {
  const { recipe } = initialDoc
  const reset = after({ type: 'reset', recipe, turnsCutoutOn: true })
  expect(reset.past).toHaveLength(1)
  const later = reduce(reset, faceDetail(0.8))
  expect(reduce(later, { type: 'undo' }).cutout).toBeUndefined()
  const undone = reduce(reduce(later, { type: 'undo' }), { type: 'undo' })
  expect(undone.cutout).toEqual({ on: false })
  expect(reduce(undone, { type: 'redo' }).cutout).toEqual({ on: true })
  expect(reduce(reset, faceDetail(reset.present.recipe.faceDetail)).past).toHaveLength(1)
})

it('keeps the settings saved right after a reset that turned the cutout on, and what its undo takes back', () => {
  const { recipe } = initialDoc
  const reset = after({ type: 'reset', recipe, turnsCutoutOn: true })
  const source = { kind: 'preset' as const, id: 'saved' }
  const saved = reduce(reset, { type: 'apply', doc: { recipe, source } })
  expect(saved.present.source).toEqual(source)
  expect(saved.past).toHaveLength(1)
  expect(reduce(saved, { type: 'undo' }).cutout).toEqual({ on: false })
})

it('keeps the turn as it keeps the crop: through looks and pasted settings, undone with them, gone with the photo', () => {
  const frame = { aspect: 'original' as const, crop: { x: 0, y: 0, width: 30, height: 40 } }
  const turned = after({ type: 'turn', turn: { rotate: 90 }, frame })
  expect(turned.present).toMatchObject({ turn: { rotate: 90 }, frame })
  expect(turned.past).toHaveLength(1)
  expect(reduce(turned, { type: 'undo' }).present.turn).toBeUndefined()
  const applied = reduce(turned, { type: 'apply', doc: openedDoc('Pasted settings', initialDoc.recipe) })
  expect(applied.present.turn).toEqual({ rotate: 90 })
  expect(reduce(turned, { type: 'photo' }).present.turn).toBeUndefined()
  expect(reduce(turned, { type: 'reset', recipe: initialDoc.recipe }).present.turn).toBeUndefined()
})

it('takes a straightening drag in one step, and gives it back with a crop that is cancelled', () => {
  const angle = (straighten: number) => ({ type: 'turn' as const, turn: { straighten }, frame: undefined, transient: true })
  const dragged = after(angle(3), angle(7), { type: 'commit' })
  expect(dragged.past).toHaveLength(1)
  expect(dragged.present.turn).toEqual({ straighten: 7 })
  const cancelled = after({ type: 'crop' }, angle(5), { type: 'cancel' })
  expect(cancelled.present.turn).toBeUndefined()
  expect(cancelled.past).toHaveLength(0)
})

it('takes a background picture as a step, keeps it through looks and the next photo, and drops it at a reset', () => {
  const picture = { file: new Blob(), tone: undefined, shape: 1 }
  const chosen = after({ type: 'picture', picture })
  expect(chosen.present.picture).toBe(picture)
  expect(reduce(chosen, { type: 'undo' }).present.picture).toBeUndefined()
  const applied = reduce(chosen, { type: 'apply', doc: openedDoc('Pasted settings', initialDoc.recipe) })
  expect(applied.present.picture).toBe(picture)
  expect(reduce(chosen, { type: 'photo' }).present.picture).toBe(picture)
  expect(reduce(chosen, { type: 'reset', recipe: initialDoc.recipe }).present.picture).toBeUndefined()
})

const addBranch: Action = {
  type: 'branches',
  update: (branches) => added(branches, lookDoc(looks.find((look) => look.id === 'a-phosphor')!)),
}
const styleOf = (history: History) => history.present.recipe.style.id
const branchesOf = (history: History) => viewOf(history.present)!.branches.list

it('adds a branch as one step, and shows it', () => {
  const two = after(addBranch)
  expect(two.past).toHaveLength(1)
  expect(branchesOf(two)).toHaveLength(2)
  expect(two.present.recipe).toEqual(branchesOf(two)[1]!.recipe)
  expect(reduce(two, { type: 'undo' }).present).toBe(initialDoc)
})

it('writes a change to the branch shown, and the shared settings to all', () => {
  const two = after(addBranch, faceDetail(0.9), { type: 'select', id: 1 }, {
    type: 'edit',
    update: (recipe) => ({ ...recipe, seed: 7 }),
  })
  expect(branchesOf(two).map(({ recipe }) => [recipe.seed === 7, recipe.faceDetail])).toEqual([[true, 0.9], [false, 0.9]])
  const undone = reduce(two, { type: 'undo' })
  expect(branchesOf(undone)[0]!.recipe.seed).toBe(initialDoc.recipe.seed)
})

it('selects without a step, keeping a change still being made', () => {
  const two = after(addBranch, faceDetail(0.9, true), { type: 'select', id: 1 })
  expect(two.past).toHaveLength(2)
  expect(styleOf(two)).toBe(initialDoc.recipe.style.id)
  expect(reduce(two, { type: 'select', id: 1 })).toBe(two)
  expect(reduce(two, { type: 'select', id: 9 })).toEqual(two)
})

it('keeps the shared settings when a look is applied to one of several branches', () => {
  const look = openedDoc('Shared look', { ...initialDoc.recipe, faceDetail: 0 })
  const two = after(faceDetail(0.9), addBranch, { type: 'apply', doc: look })
  expect(two.present.recipe.faceDetail).toBe(0.9)
  expect(two.present.source).toBe(look.source)
  expect(branchesOf(two)).toHaveLength(2)
})

it('switches an effect off and on again as it was, each a step, and takes it away', () => {
  const [step] = phosphor.present.recipe.post
  const off = reduce(phosphor, { type: 'step', id: step!.id, to: 'off' })
  expect(off.present.recipe.post).not.toContain(step)
  expect(off.present.bypassed).toEqual([step])
  const on = reduce(off, { type: 'step', id: step!.id, to: 'on' })
  expect(on.present.recipe.post).toEqual(phosphor.present.recipe.post)
  expect(on.present.bypassed).toBeUndefined()
  const gone = reduce(off, { type: 'step', id: step!.id, to: 'gone' })
  expect(gone.present.bypassed).toBeUndefined()
  expect(gone.past).toHaveLength(2)
  expect(reduce(gone, { type: 'undo' }).present.bypassed).toEqual([step])
})

it('keeps the branches through a reset and another photo', () => {
  const two = after(addBranch, { type: 'reset', recipe: initialDoc.recipe }, { type: 'photo' })
  expect(branchesOf(two)).toHaveLength(2)
  expect(two.present.recipe.style.id).toBe(initialDoc.recipe.style.id)
})

it('switches on an effect the look does not have, as made', () => {
  const history = after({ type: 'step', id: 'kaleidoscope', to: 'on' })
  expect(history.present.recipe.post.map(({ id }) => id)).toContain('kaleidoscope')
  expect(history.past).toHaveLength(1)
  expect(reduce(history, { type: 'step', id: 'kaleidoscope', to: 'on' }).past).toHaveLength(1)
})
