import { describe, expect, it } from 'vitest'
import { parseRecipe } from '../../../src/effects'
import { groundOf, layersOf, type Recipe } from '../../../src/engine'
import { sectionReset } from '../../../src/editor/inspector/sections'
import { added, drawnProblem, duplicated, moved, nextLayer, removed, stackOf, titles, viewOf, within, withLook, withStack } from '../../../src/editor/layers/stack'

const recipe = (changes: object = {}): Recipe => parseRecipe({ version: 1, style: { id: 'ascii' }, ...changes })
const red = { mode: 'palette', background: '#FF0000', ink: '#FFFFFF' } as const
const blue = { mode: 'palette', background: '#0000FF', ink: '#FFFFFF' } as const
const two = recipe({ color: red, layers: [{ style: { id: 'braille' }, color: blue, area: 'background', opacity: 0.5, name: 'Behind' }] })
const styles = (of: Recipe) => stackOf(of).map((layer) => layer.style.id)

describe('the stack of a recipe', () => {
  it('lists the recipe’s own style first, with its opacity and area', () => {
    expect(stackOf(recipe({ styleOpacity: 0.4, blend: 'screen' }))).toMatchObject([{ style: { id: 'ascii' }, opacity: 0.4, blend: 'screen', area: 'subject' }])
    expect(styles(two)).toEqual(['ascii', 'braille'])
  })

  it('moves a layer to the bottom and back without losing a setting', () => {
    const swapped = moved(two, 1, 0)
    expect(styles(swapped)).toEqual(['braille', 'ascii'])
    expect(swapped).toMatchObject({ styleOpacity: 0.5, area: 'background', name: 'Behind', color: blue })
    const back = moved(swapped, 0, 1)
    expect(back).toEqual(two)
  })

  it('keeps the color under the backdrops where another layer takes the bottom', () => {
    const swapped = moved(two, 0, 1)
    expect(swapped.ground).toBe('#FF0000')
    expect(groundOf(removed(two, 0))).toBe('#FF0000')
    // Nothing to keep where the colors agree, and nothing moves above the bottom.
    expect(moved(recipe({ layers: [{ style: { id: 'braille' }, color: recipe().color }] }), 0, 1).ground).toBeUndefined()
    expect(removed(two, 1).ground).toBeUndefined()
  })

  it('adds above, up to four, and keeps the last', () => {
    const one = recipe()
    expect(styles(added(one, nextLayer(one, recipe({ style: { id: 'braille' } }), true)))).toEqual(['ascii', 'braille'])
    expect(nextLayer(one, one, true).area).toBe('background')
    expect(nextLayer(one, one, false).area).toBe('subject')
    expect(nextLayer(two, one, true).area).toBe('subject')
    const four = duplicated(duplicated(two, 0), 0)
    expect(styles(four)).toEqual(['ascii', 'ascii', 'ascii', 'braille'])
    expect(duplicated(four, 0)).toBe(four)
    expect(added(four, nextLayer(four, one, false))).toBe(four)
    expect(removed(one, 0)).toBe(one)
  })

  it('shows one layer as a recipe of its own, and writes a change of it back to that layer', () => {
    expect(viewOf(two, 1)).toMatchObject({ style: { id: 'braille' }, styleOpacity: 0.5, color: blue, backdrop: 'palette' })
    const changed = within(two, 1, (now) => ({ ...now, styleOpacity: 0.2, backdrop: 'transparent' }))
    expect(layersOf(changed, {})[1]!.layer.opacity).toBe(0.2)
    expect(changed).toMatchObject({ backdrop: 'transparent', style: { id: 'ascii' }, styleOpacity: 1 })
  })

  it('gives the ground back to the bottom layer once its background color is chosen anew', () => {
    const swapped = moved(two, 0, 1)
    const inked = within(swapped, 0, (now) => ({ ...now, color: { ...now.color, ink: '#000000' } }))
    expect(inked.ground).toBe('#FF0000')
    const painted = within(swapped, 0, (now) => ({ ...now, color: { ...now.color, background: '#00FF00' } }))
    expect(painted.ground).toBeUndefined()
    // A layer above has no say in it.
    expect(within(swapped, 1, (now) => ({ ...now, color: { ...now.color, background: '#00FF00' } })).ground).toBe('#FF0000')
  })

  it('takes a look’s style and colors for one layer alone', () => {
    const look = recipe({ style: { id: 'half-block' }, color: blue, backdrop: 'transparent', post: [] })
    const changed = withLook(two, 1, look)
    expect(styles(changed)).toEqual(['ascii', 'half-block'])
    expect(stackOf(changed)[1]).toMatchObject({ area: 'background', opacity: 0.5, name: 'Behind', color: blue })
    expect(changed.backdrop).toBe('palette')
  })
})

it('numbers the second of two layers that would be called alike, from the bottom up', () => {
  const ascii = { style: { id: 'ascii' } }
  const of = recipe({ layers: [ascii, { ...ascii, name: 'Outline' }, ascii] })
  expect(titles(stackOf(of))).toEqual(['ASCII', 'ASCII 2', 'Outline', 'ASCII 3'])
})

it('takes the layers of a look that has its own, and its ground with them', () => {
  const look = recipe({ color: blue, layers: [{ style: { id: 'full-block' } }] })
  const changed = withStack(moved(two, 0, 1), look)
  expect(styles(changed)).toEqual(['ascii', 'full-block'])
  expect(changed).toMatchObject({ color: blue, backdrop: 'palette' })
  expect(changed.ground).toBeUndefined()
})

it('judges the contrast by the lowest layer that shows', () => {
  // White marks on white are hard to see, but the layer that draws them is at no opacity.
  const white = { mode: 'palette', background: '#FFFFFF', ink: '#FFFFFF' } as const
  const faint = recipe({ color: white, styleOpacity: 0, backdrop: 'color', backdropColor: '#FFFFFF', layers: [{ style: { id: 'braille' }, color: white }] })
  expect(drawnProblem(faint, {}, false)?.layer).toBe(1)
})

describe('what is under the backdrops', () => {
  const black = { mode: 'palette', background: '#0D0D0F', ink: '#FFFFFF' } as const
  const night = { mode: 'palette', background: '#051826', ink: '#62E6FF' } as const

  it('stays where the style of a layer above with that very color changes', () => {
    const swapped = moved(recipe({ color: black, layers: [{ style: { id: 'braille' }, color: night }] }), 0, 1)
    expect(groundOf(swapped)).toBe('#0D0D0F')
    const changed = within(swapped, 1, (view) => parseRecipe({ ...view, style: { id: 'half-block' } }))
    expect(changed.layers![0]!.style.id).toBe('half-block')
    expect(groundOf(changed)).toBe('#0D0D0F')
  })

  it('is reset by the color in effect, not by how it is held', () => {
    const own = recipe({ color: black, layers: [{ style: { id: 'braille' }, color: night }] })
    const swapped = moved(own, 0, 1)
    expect(sectionReset('layers', swapped, own)).toBeUndefined()
    const lost = removed(swapped, 1)
    expect(sectionReset('layers', { ...lost, ground: '#FF0000' }, own)).toBeDefined()
    expect(groundOf(sectionReset('layers', { ...lost, ground: '#FF0000' }, own)!(lost))).toBe('#0D0D0F')
    expect(groundOf(sectionReset('layers', { ...lost, ground: '#FF0000' }, own)!({ ...lost, ground: '#FF0000' }))).toBe('#0D0D0F')
  })

  it('stays where the bottom layer alone takes a look', () => {
    const own = recipe({ color: black, layers: [{ style: { id: 'braille' }, color: night }] })
    const changed = withLook(own, 0, recipe({ style: { id: 'half-block' }, color: blue }))
    expect(changed.color).toMatchObject(blue)
    expect(groundOf(changed)).toBe('#0D0D0F')
    // Back on a look of that very color, nothing is kept apart.
    expect(withLook(changed, 0, recipe({ color: black })).ground).toBeUndefined()
  })
})
