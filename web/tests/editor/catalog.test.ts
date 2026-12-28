import { afterEach, expect, it, vi } from 'vitest'
import { parseRecipe, registry } from '../../src/effects'
import { rgb } from '../../src/engine'
import { adjustParams, categories, categoryOf, listing, tagOf, looksFor, needsMask, paletteOf, shortName, stepOf, swatches, swatchOf, withStyle, withSwatch } from '../../src/editor/catalog'
import { loadFavorites, loadPresets, storeFavorites, storePresets } from '../../src/editor/presets'
import { looks } from '../../src/looks'

afterEach(() => vi.unstubAllGlobals())

it('lists without a cutout only the looks that show what they are named for', () => {
  expect(looksFor(true)).toEqual(looks)
  const listed = looksFor(false).map((look) => look.id)
  const hidden = looks.map((look) => look.id).filter((id) => !listed.includes(id))
  expect(hidden).toEqual(['poster-sticker', 'comic-sticker', 'low-duo', 'oil-blur', 'afterimage'])
})

it('knows the effects that draw from the cutout alone', () => {
  expect(registry.post.map((effect) => effect.id).filter(needsMask)).toEqual(['drop-shadow', 'outline', 'echo'])
})

it('keeps colors, effects and adjustments when the style changes', () => {
  const recipe = looks.find((look) => look.id === 'a-phosphor')!.recipe
  const changed = withStyle(recipe, 'braille')
  expect(changed.style.id).toBe('braille')
  expect(changed).toMatchObject({ color: recipe.color, post: recipe.post, adjust: recipe.adjust })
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

function storage(initial?: string, key = 'portraitator-presets') {
  const values = new Map(initial === undefined ? [] : [[key, initial]])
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

it('lists every look under one of the categories', () => {
  const listed = (category: string) => looks.filter((look) => categoryOf(look) === category).map((look) => look.id)
  expect(listed('Text')).toEqual(['a-classic', 'a-phosphor', 'a-colorblocks', 'br-cyan', 'br-ink', 'afterimage', 'projection'])
  expect(listed('Pixel')).toEqual(['h-color', 'px-pop', 'd-handheld', 'd-atkinson', 'd-color', 'd-sepia', 'led-amber', 'led-ice', 'bricks', 'beads', 'beads-ember', 'knit-color', 'knit-wool', 'stitch', 'mosaic-tiles', 'block-duo', 'thermal', 'sorted', 'ribbed', 'anamorphic'])
  expect(listed('Print')).toEqual(['ht-sun', 'ht-color', 'cmyk', 'riso', 'riso-sun', 'poster-screen', 'poster-sticker', 'comic', 'comic-sticker', 'engraved-note', 'mirrors'])
  expect(listed('Lines')).toEqual(['wood', 'scan-navy', 'spiral-ink', 'flow-red', 'contour-topo', 'rings-ink', 'pencil', 'marbled'])
  expect(listed('Shapes')).toEqual(['stipple-gold', 'low-duo', 'glass', 'tri-photo', 'hex-photo', 'voxel-candy', 'oil-blur'])
  expect(looks.every((look) => categories.includes(categoryOf(look)))).toBe(true)
})

const contrast = (one: string, other: string) => {
  const light = (color: string) => {
    const [r, g, b] = rgb(color).map((value) => (value / 255 <= 0.04045 ? value / 3294.6 : ((value / 255 + 0.055) / 1.055) ** 2.4))
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
  }
  const [high, low] = [light(one), light(other)].sort((a, b) => b - a)
  return (high! + 0.05) / (low! + 0.05)
}

it('offers palettes whose ink and accent read on their background', () => {
  for (const { id, background, ink, accent } of swatches) {
    expect(contrast(background, ink), id).toBeGreaterThanOrEqual(7)
    expect(contrast(background, accent!), id).toBeGreaterThanOrEqual(3)
  }
})

it('puts a palette on a recipe and gives the look its own colors back', () => {
  const own = looks.find((look) => look.id === 'a-colorblocks')!.recipe
  expect(swatchOf(own, own)).toBe('look')
  const teal = withSwatch(own, own, 'teal')
  expect(teal.color).toMatchObject({ mode: 'palette', background: '#2EC4B6' })
  expect(parseRecipe(teal)).toEqual(teal)
  expect(swatchOf(teal, own)).toBe('teal')
  expect(swatchOf({ ...teal, color: { ...teal.color, ink: '#000000' } }, own)).toBe('')
  expect(withSwatch(teal, own, 'look').color).toEqual(own.color)
})

it('keeps the starred looks', () => {
  storage(undefined, 'portraitator-favorites')
  expect(loadFavorites()).toEqual([])
  expect(storeFavorites(['riso'])).toBe(true)
  expect(loadFavorites()).toEqual(['riso'])
  storage('[1, "comic"]', 'portraitator-favorites')
  expect(loadFavorites()).toEqual(['comic'])
  storage('{', 'portraitator-favorites')
  expect(loadFavorites()).toEqual([])
})

it('tells a look colored by the photo from one in one ink or two', () => {
  const recipe = parseRecipe({ version: 1, style: { id: 'ascii' } })
  const color = (changes: object) => ({ ...recipe, color: { ...recipe.color, accent: undefined, ...changes } })
  expect(tagOf(color({ mode: 'photo' }))).toBe('Color')
  expect(tagOf(color({ mode: 'palette' }))).toBe('Mono')
  expect(tagOf(color({ mode: 'palette', accent: '#FF0000' }))).toBe('Duotone')
})

it('lists a tab under headings, narrowed by category and by what is searched', () => {
  const saved = [{ id: 'mine', name: 'Holiday', recipe: looks[0]!.recipe }]
  const shown = (changes: Partial<Parameters<typeof listing>[0]>) =>
    listing({ tab: 'Explore', category: 'All', query: '', looks, saved, favorites: ['riso'], ...changes })
  const ids = (groups: ReturnType<typeof listing>) => groups.flatMap((group) => group.items.map((item) => item.id))

  expect(shown({}).map((group) => group.title)).toEqual(['Text', 'Pixel', 'Print', 'Lines', 'Shapes'])
  expect(ids(shown({}))).toHaveLength(looks.length)
  expect(shown({ category: 'Print' })).toHaveLength(1)
  expect(ids(shown({ tab: 'Favorites' }))).toEqual(['riso'])
  expect(ids(shown({ tab: 'Saved' }))).toEqual(['mine'])
  expect(ids(shown({ tab: 'Saved', query: 'holi' }))).toEqual(['mine'])
  // A style's name and a tag are found, not only the look's name.
  expect(ids(shown({ query: 'braille' }))).toEqual(['br-cyan', 'br-ink'])
  const duotone = looks.filter((look) => tagOf(look.recipe) === 'Duotone').map((look) => look.id)
  expect(ids(shown({ query: 'duotone' }))).toEqual(expect.arrayContaining(duotone))
  expect(shown({ query: 'nothing like it' })).toEqual([])
})
