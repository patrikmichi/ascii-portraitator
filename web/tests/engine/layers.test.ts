import { describe, expect, it } from 'vitest'
import { shareLink, readLink } from '../../src/editor/project/share'
import { parseRecipe as parseShipped } from '../../src/effects'
import { buildRecipe } from '../../src/headless/recipe'
import { createCellGrid, createRegistry, filled, layersOf, maxLayers, parseRecipe, RecipeError, spread } from '../../src/engine'
import { testEffects } from '../fixtures/effects'

const registry = createRegistry(testEffects)
const base = { version: 1, style: { id: 'tone' } }
const layer = { style: { id: 'soft' } }

function rejected(changes: object): RecipeError {
  try {
    parseRecipe({ ...base, ...changes }, registry)
  } catch (error) {
    if (error instanceof RecipeError) return error
    throw error
  }
  throw new Error('the recipe was accepted')
}

describe('the ground under the backdrops', () => {
  const color = { background: '#102040' }

  it('is kept only when it is not the background of the bottom layer', () => {
    expect(parseRecipe({ ...base, color, ground: '#ff0000' }, registry).ground).toBe('#FF0000')
    for (const ground of [undefined, '#102040']) {
      expect(parseRecipe({ ...base, color, ground }, registry)).toEqual(parseRecipe({ ...base, color }, registry))
      expect(parseRecipe({ ...base, color, ground }, registry)).not.toHaveProperty('ground')
    }
  })

  it('is checked like the other colors', () => {
    expect(() => parseRecipe({ ...base, ground: 'sand' }, registry)).toThrow(RecipeError)
  })

  it('gives way to a background that a job sets', () => {
    const recipe = { version: 1, style: { id: 'ascii' }, color: { background: '#102040' }, ground: '#FF0000' }
    expect(buildRecipe({ recipe }, undefined, 1000).ground).toBe('#FF0000')
    expect(buildRecipe({ recipe, ink: '#FFFFFF' }, undefined, 1000).ground).toBe('#FF0000')
    expect(buildRecipe({ recipe, background: '#00FF00' }, undefined, 1000)).not.toHaveProperty('ground')
    expect(buildRecipe({ recipe, preset: 'white-on-purple' }, undefined, 1000)).not.toHaveProperty('ground')
  })
})

describe('layers of a recipe', () => {
  it('leave a recipe without them as it was, whether left out or given at their defaults', () => {
    const plain = parseRecipe(base, registry)
    expect(Object.keys(plain).filter((key) => ['layers', 'area', 'hidden', 'name'].includes(key))).toEqual([])
    const given = parseRecipe({ ...base, layers: [], area: 'subject', hidden: false }, registry)
    expect(JSON.stringify(given)).toBe(JSON.stringify(plain))
  })

  it('are filled in, and unchanged by a second check', () => {
    const recipe = parseRecipe({ ...base, name: 'Portrait', area: 'all', hidden: true, layers: [layer] }, registry)
    expect(recipe).toMatchObject({ name: 'Portrait', area: 'all', hidden: true })
    expect(recipe.layers).toEqual([
      {
        style: { id: 'soft', params: expect.any(Object) },
        font: 'dejavu',
        intensity: { brightness: 0, contrast: 0, coverage: 1 },
        color: expect.objectContaining({ mode: 'palette', count: 8 }),
        area: 'subject',
        opacity: 1,
        blend: 'normal',
        hidden: false,
      },
    ])
    expect(parseRecipe(JSON.parse(JSON.stringify(recipe)), registry)).toEqual(recipe)
  })

  it.each([
    [{ layers: {} }, 'layers'],
    [{ layers: Array(maxLayers + 1).fill(layer) }, 'layers'],
    [{ layers: [layer, {}] }, 'layers[1].style.id'],
    [{ layers: [{ ...layer, post: [] }] }, 'layers[0].post'],
    [{ layers: [{ ...layer, opacity: 2 }] }, 'layers[0].opacity'],
    [{ layers: [{ ...layer, area: 'face' }] }, 'layers[0].area'],
    [{ layers: [{ ...layer, color: { ink: 'x' } }] }, 'layers[0].color.ink'],
    [{ layers: [{ ...layer, intensity: { coverage: 2 } }] }, 'layers[0].intensity.coverage'],
    [{ layers: [{ style: { id: 'soft', params: { nothing: 1 } } }] }, 'layers[0].style.params.nothing'],
    [{ layers: [{ ...layer, name: 'x'.repeat(41) }] }, 'layers[0].name'],
    [{ area: 'face' }, 'area'],
    [{ hidden: 1 }, 'hidden'],
  ])('refuse %j, naming %s', (changes, field) => {
    expect(rejected(changes).field).toBe(field)
  })
})

describe('the layers that are drawn', () => {
  const recipe = parseRecipe(
    { ...base, layers: [{ ...layer, area: 'background' }, { ...layer, hidden: true }, { ...layer, area: 'all' }] },
    registry,
  )

  it('are all but the hidden ones, from the bottom up, with a cutout', () => {
    const found = layersOf(recipe, { mask: {} })
    expect(found.map((each) => each.omitted)).toEqual([undefined, undefined, 'hidden', undefined])
    expect(found.map((each) => each.layer.area)).toEqual(['subject', 'background', 'subject', 'all'])
  })

  it('leave out the background without a cutout', () => {
    expect(layersOf(recipe, {}).map((each) => each.omitted)).toEqual([undefined, 'no cutout', 'hidden', undefined])
  })

  it('has the recipe\u2019s own style at the bottom, with its opacity and blend mode', () => {
    const own = parseRecipe({ ...base, name: 'Own', styleOpacity: 0.5, blend: 'screen' }, registry)
    expect(layersOf(own, {})).toEqual([
      { index: 0, layer: expect.objectContaining({ name: 'Own', style: own.style, opacity: 0.5, blend: 'screen' }) },
    ])
  })
})

it('spreads the covered samples into the faint ones around them, and no others', () => {
  const data = new Uint8ClampedArray([0, 0, 0, 0, 1, 2, 3, 200, 4, 5, 6, 90, 0, 0, 0, 10, 0, 0, 0, 0])
  const out = spread({ width: 5, height: 1, data }, 1)
  expect([...out.data]).toEqual([1, 2, 3, 200, 1, 2, 3, 200, 4, 5, 6, 90, 4, 5, 6, 90, 0, 0, 0, 0])
  expect(data[3]).toBe(0)
})

it('fills only the cells that hold nothing from another grid', () => {
  const own = createCellGrid(3, 1, ['a'])
  own.index.set([0, 1, 0])
  own.coverage.set([0, 200, 0])
  const past = createCellGrid(3, 1, ['a'])
  past.index.set([3, 4, 0])
  past.coverage.set([90, 90, 0])
  past.colors.set([1, 2, 3, 4, 5, 6])
  const out = filled(own, past)
  expect([...out.coverage]).toEqual([90, 200, 0])
  expect([...out.index]).toEqual([3, 1, 0])
  expect([...out.colors.subarray(0, 6)]).toEqual([1, 2, 3, 0, 0, 0])
  expect(own.coverage[0]).toBe(0)
})

it('fits four layers with all their settings into a share link', () => {
  const styles = ['ascii', 'edge-ascii', 'word-fill', 'typewriter']
  const color = { mode: 'photo-palette', background: '#2C0842', ink: '#F7FAFF', accent: '#BBA4D3', count: 16 }
  const intensity = { brightness: -0.25, contrast: 0.25, coverage: 0.75 }
  const upper = styles.slice(1).map((id) => ({
    name: 'A layer name of the greatest length here',
    style: { id },
    color,
    intensity,
    area: 'background',
    opacity: 0.85,
    blend: 'color-dodge',
  }))
  const recipe = parseShipped({ version: 1, style: { id: styles[0] }, color, intensity, layers: upper })
  const link = shareLink(recipe, { origin: 'https://example.com', hostname: 'example.com', pathname: '/' })!
  expect(link.length).toBeLessThan(20_000)
  expect(readLink(link.slice(link.indexOf('#')))).toEqual(recipe)
})
