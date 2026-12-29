import { expect, it } from 'vitest'
import { buildRecipe } from '../../src/headless/recipe'

const withCurve = (value: string) => buildRecipe({ sets: [{ effect: 'curves', param: 'rgb', value }] }, 'ascii', 400)

it('takes the points of a curve as a list', () => {
  const [curves] = withCurve('[[0,20],[128,140],[255,255]]').post
  expect(curves).toMatchObject({ id: 'curves', params: { rgb: [[0, 20], [128, 140], [255, 255]] } })
})

it('puts a picture that was given behind the subject, whatever the look had there', () => {
  expect(buildRecipe({ picture: 'http://127.0.0.1/job/picture' }, 'ascii', 400).backdrop).toBe('picture')
  expect(buildRecipe({ picture: 'u', recipe: { version: 1, backdrop: 'blurred' } }, 'ascii', 400).backdrop).toBe('picture')
  expect(buildRecipe({}, 'ascii', 400).backdrop).toBe('palette')
})

it('refuses a curve that is no list of points, naming the setting', () => {
  expect(() => withCurve('steep')).toThrow('post[0].params.rgb: must be a list of 2 to 8 points')
  expect(() => withCurve('[[0,0]]')).toThrow('post[0].params.rgb')
})
