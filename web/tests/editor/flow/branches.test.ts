import { describe, expect, it } from 'vitest'
import { parseRecipe } from '../../../src/effects'
import { added, applied, changed, mostBranches, readBranches, removed, select, selectedBranch, single } from '../../../src/editor/flow/branches'
import { savedBranches } from './saved'

const recipe = (id: string, extra: object = {}) => parseRecipe({ version: 1, style: { id }, ...extra })
const source = { kind: 'look' as const, id: 'one' }
const content = (id: string, extra?: object) => ({ recipe: recipe(id, extra), source })
const styles = ({ list }: ReturnType<typeof single>) => list.map((branch) => branch.recipe.style.id)
const developed = ({ list }: ReturnType<typeof single>) => list.map((branch) => [branch.recipe.adjust.contrast, branch.recipe.faceDetail])

const two = added(single(content('ascii', { adjust: { contrast: 0.2 }, faceDetail: 0.9 })), content('dither'))

describe('branches', () => {
  it('adds one below the others with their shared settings, and selects it', () => {
    expect(styles(two)).toEqual(['ascii', 'dither'])
    expect(selectedBranch(two).recipe.style.id).toBe('dither')
    expect(developed(two)).toEqual([[0.2, 0.9], [0.2, 0.9]])
  })

  it('holds no more than four', () => {
    let branches = two
    for (let i = 0; i < 6; i++) branches = added(branches, content('halftone'))
    expect(branches.list).toHaveLength(mostBranches)
    expect(new Set(branches.list.map(({ id }) => id)).size).toBe(mostBranches)
  })

  it('changes the shared settings of all with those of the selected one, and nothing else of the others', () => {
    const next = changed(two, content('braille', { adjust: { contrast: -0.5 }, faceDetail: 0 }))
    expect(styles(next)).toEqual(['ascii', 'braille'])
    expect(developed(next)).toEqual([[-0.5, 0], [-0.5, 0]])
  })

  it('leaves a branch that shares them already as it was', () => {
    const next = changed(two, { ...selectedBranch(two), recipe: { ...selectedBranch(two).recipe, seed: 7 } })
    expect(next.list[0]).toBe(two.list[0])
  })

  it('keeps the shared settings when a look is applied beside other branches', () => {
    const next = applied(two, content('braille', { adjust: { contrast: -1 }, faceDetail: 0 }))
    expect(styles(next)).toEqual(['ascii', 'braille'])
    expect(developed(next)).toEqual([[0.2, 0.9], [0.2, 0.9]])
  })

  it('take nothing of the document but what is their own', () => {
    const doc = { ...content('braille'), strength: { value: 50, full: {} }, frame: { aspect: 'original' }, turn: { rotate: 90 }, strokes: [] }
    for (const branches of [single(doc), changed(two, doc), applied(two, doc), added(two, doc)]) {
      const { id: _, ...own } = selectedBranch(branches)
      expect(Object.keys(own).sort()).toEqual(['recipe', 'source', 'strength'])
      expect(own.strength).toBe(doc.strength)
    }
  })

  it('takes a look whole while there is one branch', () => {
    const next = applied(single(content('ascii')), content('braille', { adjust: { contrast: -1 }, faceDetail: 0 }))
    expect(developed(next)).toEqual([[-1, 0]])
  })

  it('selects only a branch there is', () => {
    expect(selectedBranch(select(two, 1)).recipe.style.id).toBe('ascii')
    expect(select(two, 9)).toBe(two)
  })

  it('removes one, moving the selection to its neighbor, and keeps the last', () => {
    const rest = removed(two, two.selected)
    expect(styles(rest)).toEqual(['ascii'])
    expect(rest.selected).toBe(1)
    expect(removed(rest, 1)).toBe(rest)
    expect(removed(two, 1).selected).toBe(two.selected)
  })

  it('are saved and read back', () => {
    const saved = JSON.parse(JSON.stringify(savedBranches(select(two, 1)))) as object
    expect(readBranches(saved, () => source)).toEqual(select(two, 1))
  })

  it.each([
    { branches: [], selected: 0 },
    { branches: Array.from({ length: 5 }, () => recipe('ascii')), selected: 0 },
    { branches: [recipe('ascii')], selected: 1 },
    { branches: Object.assign(new Array(2), { 0: recipe('ascii') }), selected: 0 },
    { branches: [recipe('ascii')], selected: '0' },
    { branches: [{ version: 1, style: { id: 'none' } }], selected: 0 },
    {},
  ])('are not read from a file that holds something else: %o', (saved) => {
    expect(() => readBranches(saved, () => source)).toThrow()
  })
})
