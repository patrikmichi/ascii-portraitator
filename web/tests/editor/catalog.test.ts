import { afterEach, expect, it, vi } from 'vitest'
import { parseRecipe, registry } from '../../src/effects'
import { adjustParams, looksFor, needsMask, paletteOf, shortName, stepOf, styleSample, withStyle } from '../../src/editor/catalog'
import { loadPresets, storePresets } from '../../src/editor/presets'
import { looks } from '../../src/looks'

afterEach(() => vi.unstubAllGlobals())

it('lists without a cutout only the looks that show what they are named for', () => {
  expect(looksFor(true)).toEqual(looks)
  const listed = looksFor(false).map((look) => look.id)
  const hidden = looks.map((look) => look.id).filter((id) => !listed.includes(id))
  expect(hidden).toEqual(['poster-sticker', 'comic-sticker', 'low-duo', 'oil-blur'])
})

it('knows the effects that draw from the cutout alone', () => {
  expect(registry.post.map((effect) => effect.id).filter(needsMask)).toEqual(['drop-shadow', 'outline'])
})

it('keeps colors, effects and adjustments when the style changes', () => {
  const recipe = looks.find((look) => look.id === 'a-phosphor')!.recipe
  const changed = withStyle(recipe, 'braille')
  expect(changed.style.id).toBe('braille')
  expect(changed).toMatchObject({ color: recipe.color, post: recipe.post, adjust: recipe.adjust })
  expect(styleSample(recipe, 'braille')).toMatchObject({ color: recipe.color, post: [] })
})

it('gives every number setting a step that fits its range', () => {
  const params = [...registry.styles, ...registry.post].flatMap((effect) => effect.params).concat(adjustParams)
  for (const param of params) {
    if (param.type !== 'number') continue
    const steps = (param.max - param.min) / stepOf(param)
    expect(steps, param.id).toBeGreaterThanOrEqual(1)
    expect(steps, param.id).toBeLessThanOrEqual(1000)
  }
})

it('names the palette in use, and none for other colors', () => {
  const recipe = parseRecipe({ version: 1, style: { id: 'ascii' } })
  expect(paletteOf(recipe)?.label).toBe('White on purple')
  expect(paletteOf({ ...recipe, color: { ...recipe.color, ink: '#000000' } })).toBeUndefined()
})

it('leaves out the middle of a long name', () => {
  expect(shortName('short', 9)).toBe('short')
  expect(shortName('holiday-portrait-final.jpg', 11)).toBe('holid…l.jpg')
})

function storage(initial?: string) {
  const values = new Map(initial === undefined ? [] : [['portraitator-presets', initial]])
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
  })
}

it('reads back the presets it stored and leaves out what is not one', () => {
  storage()
  const preset = { id: 'one', name: 'Mine', recipe: looks[0]!.recipe }
  expect(storePresets([preset])).toBe(true)
  expect(loadPresets()).toEqual([preset])

  storage(JSON.stringify([preset, { ...preset, recipe: { version: 9 } }, null]))
  expect(loadPresets()).toEqual([preset])
  storage('not json')
  expect(loadPresets()).toEqual([])
})
