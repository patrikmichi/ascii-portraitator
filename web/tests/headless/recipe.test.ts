import { expect, it } from 'vitest'
import { buildPicture, buildRecipe, exportName, leftOut, type Choices } from '../../src/headless/recipe'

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

const merged = {
  version: 2,
  nodes: [
    { id: 'a', type: 'look', style: { id: 'ascii' } },
    { id: 'b', type: 'look', style: { id: 'dither' } },
    { id: 'm', type: 'merge', inputs: ['a', 'b'] },
  ],
}

it('takes a merged recipe as it is, and no option that would not say which side it means', () => {
  expect(buildPicture({ recipe: merged, sets: [] }, undefined, 400)).toMatchObject({ version: 2 })
  const set: [Choices, string | undefined][] = [
    [{ columns: 80 }, undefined],
    [{ preset: 'black-on-white' }, undefined],
    [{ sets: [{ effect: 'grain', param: 'amount', value: '1' }] }, undefined],
    [{}, 'ascii'],
  ]
  for (const [choices, style] of set) {
    expect(() => buildPicture({ recipe: merged, ...choices }, style, 400)).toThrow('A merged recipe is drawn as it is')
  }
})

it('takes a background picture for a merged recipe only where a side would show it', () => {
  expect(() => buildPicture({ recipe: merged, picture: 'u' }, undefined, 400)).toThrow('No side of the merged recipe has a picture backdrop')
  const pictured = { ...merged, nodes: [{ ...merged.nodes[0], backdrop: 'picture' }, ...merged.nodes.slice(1)] }
  expect(buildPicture({ recipe: pictured, picture: 'u' }, undefined, 400)).toMatchObject({ version: 2 })
})

const graph = {
  version: 3,
  output: 'out',
  nodes: [
    { id: 'photo', type: 'photo' },
    { id: 'a', type: 'style', input: 'photo', style: { id: 'ascii' } },
    { id: 'sand', type: 'image', picture: 'sand' },
    { id: 'm', type: 'merge', inputs: [{ from: 'a' }, { from: 'sand', blend: 'multiply' }] },
    { id: 'out', type: 'export', input: 'm', name: 'Over sand!' },
  ],
}

it('takes a graph as the recipe that says it, and as a graph where none does', () => {
  expect(buildPicture({ recipe: graph }, undefined, 400)).toMatchObject({ version: 1, style: { id: 'ascii' } })
  expect(buildPicture({ recipe: graph, images: { sand: 'u' } }, undefined, 400)).toMatchObject({ version: 3 })
  expect(() => buildPicture({ recipe: graph, columns: 90 }, undefined, 400)).toThrow('A graph is drawn as it is')
  expect(() => buildPicture({ recipe: { ...graph, output: 'sand' } }, undefined, 400)).toThrow('nodes[2].picture: needs the picture "sand"')
})

it('tells what a graph is drawn without, and the name its export gives the file', () => {
  expect(leftOut({ recipe: graph })).toEqual(['nodes[2].picture needs the picture "sand", which was not given, so it is left out.'])
  expect(leftOut({ recipe: graph, images: { sand: 'u' } })).toEqual([])
  expect(exportName({ recipe: graph })).toBe('over-sand')
  expect(exportName({ recipe: 'riso' })).toBeUndefined()
})
