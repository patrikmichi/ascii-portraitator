import { expect, it } from 'vitest'
import { contrastProblem, meanLuminance, type Tones } from '../../src/editor/background/contrast'
import { parseRecipe } from '../../src/effects'
import type { Recipe } from '../../src/engine'
import { looks } from '../../src/looks'

const recipe = (changes: object): Recipe => parseRecipe({ version: 1, style: { id: 'ascii' }, ...changes })
const white = { mode: 'palette', background: '#000000', ink: '#FFFFFF' }

/** Fixed once, the artwork is clear. */
function fixed(from: Recipe, tones: Tones = {}) {
  const fix = contrastProblem(from, tones)?.fix
  expect(fix).toBeDefined()
  const next = parseRecipe(fix!(from))
  expect(contrastProblem(next, tones)).toBeUndefined()
  return next
}

it('says nothing of an ink that stands out, nor of the looks as made', () => {
  expect(contrastProblem(recipe({ color: white }), {})).toBeUndefined()
  for (const look of looks) expect(contrastProblem(look.recipe, { subject: 0.15 }), look.id).toBeUndefined()
})

it('changes the ink where it is lost in a chosen color, and keeps the color', () => {
  const next = fixed(recipe({ color: white, backdrop: 'color', backdropColor: '#EEEEEE' }))
  expect(next.backdropColor).toBe('#EEEEEE')
  expect(next.color.ink).toBe('#000000')
})

it('counts a faded background with the look’s color behind it', () => {
  expect(contrastProblem(recipe({ color: white, backdrop: 'color', backdropColor: '#FFFFFF', backdropOpacity: 0.2 }), {})).toBeUndefined()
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
  expect(contrastProblem(on, { picture: 0.02 })).toBeUndefined()
  const next = fixed(on, { picture: 0.9 })
  expect(next).toMatchObject({ backdrop: 'picture', color: { ink: '#FFFFFF', background: '#000000' } })
  expect(next.backdropOpacity).toBeGreaterThan(0.5)
  expect(next.backdropOpacity).toBeLessThan(1)
  // No further than the limit needs.
  expect(contrastProblem({ ...next, backdropOpacity: next.backdropOpacity + 0.01 }, { picture: 0.9 })).toBeDefined()
})

it('fades a picture towards white behind dark artwork', () => {
  const photo = { mode: 'photo', background: '#101010', ink: '#FFFFFF' }
  const next = fixed(recipe({ color: photo, backdrop: 'picture' }), { picture: 0.03, subject: 0.02 })
  expect(next).toMatchObject({ backdrop: 'picture', color: { background: '#FFFFFF' } })
  expect(next.backdropOpacity).toBeGreaterThan(0)
})

it('judges the artwork as it is blended, and moves the background where no ink can help', () => {
  const washed = recipe({ color: { mode: 'palette', background: '#FFFFFF', ink: '#FFFFFF' }, blend: 'screen' })
  const next = fixed(washed)
  // Screen leaves white whatever the ink is, so the white behind it has to give way.
  expect(next.color.ink).toBe('#FFFFFF')
  expect(next.color.background).not.toBe('#FFFFFF')

  const multiplied = recipe({ color: { mode: 'palette', background: '#000000', ink: '#000000' }, blend: 'multiply' })
  expect(fixed(multiplied).color.background).not.toBe('#000000')
})

it('warns without offering a change where the style is too faint to be helped', () => {
  const faint = recipe({ color: white, styleOpacity: 0.1 })
  expect(contrastProblem(faint, {})).toEqual({})
})

it('judges a gradient all the way across, not at its two ends alone', () => {
  // Mid gray shows on black and on white, and is lost between them.
  const mid = recipe({
    color: { mode: 'palette', background: '#000000', ink: '#808080' },
    backdrop: 'gradient',
    backdropGradient: { from: '#000000', to: '#FFFFFF' },
  })
  const next = fixed(mid)
  expect(next.backdropGradient.from).not.toBe(next.backdropGradient.to)
})

it('judges the look’s color too where a picture shown whole leaves it in sight', () => {
  const black = { ...white, background: '#FFFFFF' }
  const whole = recipe({ color: black, backdrop: 'picture', backdropPicture: { fit: 'contain' } })
  const next = fixed(whole, { picture: 0.02 })
  // The bands turn black, and the picture, which the ink stood out from, stays as it was.
  expect(next).toMatchObject({ color: { ink: '#FFFFFF', background: '#000000' }, backdropOpacity: 1 })
  expect(contrastProblem(recipe({ color: black, backdrop: 'picture' }), { picture: 0.02 })).toBeUndefined()
})

it('judges the artwork by the color under the backdrop, and writes its change there', () => {
  // Another layer's color stayed under the picture when this one became the bottom.
  const lost = recipe({ color: white, ground: '#EEEEEE' })
  const inked = fixed(lost)
  expect(inked).toMatchObject({ ground: '#EEEEEE', color: { ink: '#000000', background: '#000000' } })
})

it('moves the ground that was kept, not the colors inside the marks', () => {
  const photo = { mode: 'photo', background: '#101010', ink: '#FFFFFF' }
  const next = fixed(recipe({ color: photo, ground: '#303030', backdrop: 'picture' }), { picture: 0.03, subject: 0.02 })
  expect(next).toMatchObject({ ground: '#FFFFFF', color: { background: '#101010' } })
})

it('leaves out the look’s color where a picture shown whole leaves none of it in sight', () => {
  const whole = recipe({ color: { ...white, background: '#FFFFFF' }, backdrop: 'picture', backdropPicture: { fit: 'contain' } })
  expect(contrastProblem(whole, { picture: 0.02, bands: false })).toBeUndefined()
  expect(contrastProblem(whole, { picture: 0.02, bands: true })).toBeDefined()
})

it('averages what shows of a picture alone', () => {
  const data = Uint8ClampedArray.from([255, 255, 255, 255, 0, 0, 0, 255, 0, 0, 0, 0])
  expect(meanLuminance({ data })).toBeCloseTo(0.5)
  expect(meanLuminance({ data }, Uint8Array.from([255, 0, 255]))).toBeCloseTo(1)
  expect(meanLuminance({ data: new Uint8ClampedArray(4) })).toBeUndefined()
})
