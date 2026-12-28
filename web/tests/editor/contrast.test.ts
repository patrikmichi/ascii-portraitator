import { expect, it } from 'vitest'
import { contrastFix, meanLuminance, type Tones } from '../../src/editor/background/contrast'
import { parseRecipe } from '../../src/effects'
import type { Recipe } from '../../src/engine'
import { looks } from '../../src/looks'

const recipe = (changes: object): Recipe => parseRecipe({ version: 1, style: { id: 'ascii' }, ...changes })
const white = { mode: 'palette', background: '#000000', ink: '#FFFFFF' }

/** Fixed once, the artwork is clear. */
function fixed(from: Recipe, tones: Tones = {}) {
  const fix = contrastFix(from, tones)
  expect(fix).toBeDefined()
  const next = parseRecipe(fix!(from))
  expect(contrastFix(next, tones)).toBeUndefined()
  return next
}

it('says nothing of an ink that stands out, nor of the looks as made', () => {
  expect(contrastFix(recipe({ color: white }), {})).toBeUndefined()
  for (const look of looks) expect(contrastFix(look.recipe, { subject: 0.15 }), look.id).toBeUndefined()
})

it('changes the ink where it is lost in a chosen color, and keeps the color', () => {
  const next = fixed(recipe({ color: white, backdrop: 'color', backdropColor: '#EEEEEE' }))
  expect(next.backdropColor).toBe('#EEEEEE')
  expect(next.color.ink).toBe('#000000')
})

it('counts a faded background with the look’s color behind it', () => {
  expect(contrastFix(recipe({ color: white, backdrop: 'color', backdropColor: '#FFFFFF', backdropOpacity: 0.2 }), {})).toBeUndefined()
})

it('moves both ends of a gradient that no one ink stands out from, as far as needed, and keeps them two', () => {
  const gradient = { from: '#000000', to: '#FFFFFF' }
  const next = fixed(recipe({ color: white, backdrop: 'gradient', backdropGradient: gradient }))
  const { from, to } = next.backdropGradient
  expect(from).toBe('#000000')
  expect(to).not.toBe(from)
  // Grey enough for white to show on it, and no darker.
  expect(to > '#A0A0A0' && to < '#C0C0C0').toBe(true)
})

it('moves the background where the photo gives the artwork its colors, only as far as needed', () => {
  const photo = { mode: 'photo', background: '#000000', ink: '#FFFFFF' }
  const next = fixed(recipe({ color: photo, backdrop: 'color', backdropColor: '#101010' }), { subject: 0.02 })
  expect(next.backdropColor).not.toBe('#FFFFFF')
  expect(next.backdropColor > '#404040' && next.backdropColor < '#A0A0A0').toBe(true)
})

it('judges the user’s own picture by how bright it is, and fades it rather than give it up', () => {
  const on = recipe({ color: white, backdrop: 'picture' })
  expect(contrastFix(on, { picture: 0.02 })).toBeUndefined()
  const next = fixed(on, { picture: 0.9 })
  expect(next).toMatchObject({ backdrop: 'picture', color: { ink: '#FFFFFF', background: '#000000' } })
  expect(next.backdropOpacity).toBeGreaterThan(0.5)
  expect(next.backdropOpacity).toBeLessThan(1)
  // No further than the limit needs.
  expect(contrastFix({ ...next, backdropOpacity: next.backdropOpacity + 0.01 }, { picture: 0.9 })).toBeDefined()
})

it('fades a picture towards white behind dark artwork', () => {
  const photo = { mode: 'photo', background: '#101010', ink: '#FFFFFF' }
  const next = fixed(recipe({ color: photo, backdrop: 'picture' }), { picture: 0.03, subject: 0.02 })
  expect(next).toMatchObject({ backdrop: 'picture', color: { background: '#FFFFFF' } })
  expect(next.backdropOpacity).toBeGreaterThan(0)
})

it('averages what shows of a picture alone', () => {
  const data = Uint8ClampedArray.from([255, 255, 255, 255, 0, 0, 0, 255, 0, 0, 0, 0])
  expect(meanLuminance({ data })).toBeCloseTo(0.5)
  expect(meanLuminance({ data }, Uint8Array.from([255, 0, 255]))).toBeCloseTo(1)
  expect(meanLuminance({ data: new Uint8ClampedArray(4) })).toBeUndefined()
})
