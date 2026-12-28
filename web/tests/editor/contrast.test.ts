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

it('changes a gradient that no one ink stands out from', () => {
  const next = fixed(recipe({ color: white, backdrop: 'gradient', backdropGradient: { from: '#000000', to: '#FFFFFF' } }))
  expect(next.backdropGradient).toMatchObject({ from: '#000000', to: '#000000' })
})

it('changes the background where the photo gives the artwork its colors', () => {
  const photo = { mode: 'photo', background: '#000000', ink: '#FFFFFF' }
  const next = fixed(recipe({ color: photo, backdrop: 'color', backdropColor: '#101010' }), { subject: 0.02 })
  expect(next.backdropColor).toBe('#FFFFFF')
})

it('judges the user’s own picture by how bright it is', () => {
  const on = recipe({ color: white, backdrop: 'picture' })
  expect(contrastFix(on, { picture: 0.02 })).toBeUndefined()
  expect(fixed(on, { picture: 0.9 }).color.ink).toBe('#000000')
})

it('averages what shows of a picture alone', () => {
  const data = Uint8ClampedArray.from([255, 255, 255, 255, 0, 0, 0, 255, 0, 0, 0, 0])
  expect(meanLuminance({ data })).toBeCloseTo(0.5)
  expect(meanLuminance({ data }, Uint8Array.from([255, 0, 255]))).toBeCloseTo(1)
  expect(meanLuminance({ data: new Uint8ClampedArray(4) })).toBeUndefined()
})
