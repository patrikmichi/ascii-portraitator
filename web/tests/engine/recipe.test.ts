import { describe, expect, it } from 'vitest'
import { createRegistry, parseRecipe, RecipeError, toneStyle } from '../../src/engine'
import { testEffects } from '../fixtures/effects'

const registry = createRegistry(testEffects)
const base = { version: 1, style: { id: 'tone' } }

function rejected(changes: object): RecipeError {
  try {
    parseRecipe({ ...base, ...changes }, registry)
  } catch (error) {
    if (error instanceof RecipeError) return error
    throw error
  }
  throw new Error('the recipe was accepted')
}

describe('recipes', () => {
  it('fills in every default', () => {
    expect(parseRecipe(base, registry)).toEqual({
      version: 1,
      adjust: { lift: 0, shade: 0 },
      faceDetail: 0.5,
      intensity: { brightness: 0, contrast: 0, coverage: 1 },
      font: 'dejavu',
      style: { id: 'tone', params: { columns: 96, mark: 'glyph', characters: ' .,:;-+=*%#@', invert: false, tint: '#FFFFFF' } },
      color: { mode: 'palette', background: '#2C0842', ink: '#F7FAFF', accent: '#BBA4D3', count: 8 },
      backdrop: 'palette',
      backdropSoftness: 1,
      backdropOpacity: 1,
      backdropColor: '#000000',
      backdropGradient: { from: '#000000', to: '#FFFFFF', angle: 180, shape: 'linear' },
      backdropPicture: { fit: 'cover', softness: 0 },
      styleOpacity: 1,
      blend: 'normal',
      post: [],
      seed: 1,
    })
  })

  it('keeps what it is given, and is unchanged by a second check', () => {
    const recipe = parseRecipe(
      {
        ...base,
        color: { background: 'soft blue', ink: 'f00' },
        post: [{ id: 'grain' }, { id: 'spread', scope: 'subject', params: { radius: 0.01 } }],
      },
      registry,
    )
    expect(recipe.color).toEqual({ mode: 'palette', background: '#DFECFF', ink: '#FF0000', count: 8 })
    // Post effects run in the order they are registered in.
    expect(recipe.post.map((step) => step.id)).toEqual(['spread', 'grain'])
    expect(parseRecipe(JSON.parse(JSON.stringify(recipe)), registry)).toEqual(recipe)
  })

  it('keeps the layer settings it is given', () => {
    const layers = { backdrop: 'blurred', backdropSoftness: 2.5, backdropOpacity: 0, styleOpacity: 0.3, blend: 'color-dodge' }
    expect(parseRecipe({ ...base, ...layers }, registry)).toMatchObject(layers)
  })

  it('keeps a background of its own, and fills in what it leaves out', () => {
    const recipe = parseRecipe(
      { ...base, backdrop: 'gradient', backdropColor: 'f00', backdropGradient: { to: 'soft blue', shape: 'radial' }, backdropPicture: { softness: 0.5 } },
      registry,
    )
    expect(recipe).toMatchObject({
      backdrop: 'gradient',
      backdropColor: '#FF0000',
      backdropGradient: { from: '#000000', to: '#DFECFF', angle: 180, shape: 'radial' },
      backdropPicture: { fit: 'cover', softness: 0.5 },
    })
    expect(parseRecipe(JSON.parse(JSON.stringify(recipe)), registry)).toEqual(recipe)
  })

  it.each([
    ['backdropColor', { backdropColor: 'mud' }],
    ['backdropGradient', { backdropGradient: 'red' }],
    ['backdropGradient.from', { backdropGradient: { from: 1 } }],
    ['backdropGradient.angle', { backdropGradient: { angle: 361 } }],
    ['backdropGradient.shape', { backdropGradient: { shape: 'cone' } }],
    ['backdropGradient.stops', { backdropGradient: { stops: [] } }],
    ['backdropPicture.fit', { backdropPicture: { fit: 'fill' } }],
    ['backdropPicture.softness', { backdropPicture: { softness: 2 } }],
    ['backdropPicture.href', { backdropPicture: { href: 'data:' } }],
  ])('names %s when it refuses it', (field, changes) => {
    expect(rejected(changes).field).toBe(field)
  })

  it('takes photo colors without a preset', () => {
    expect(parseRecipe({ ...base, color: { mode: 'photo' } }, registry).color).toEqual({
      mode: 'photo',
      background: '#18181B',
      ink: '#FFFFFF',
      count: 8,
    })
  })

  it.each([
    ['unknown style', { style: { id: 'oil' } }, 'style.id'],
    ['unknown post effect', { post: [{ id: 'oil' }] }, 'post[0].id'],
    ['unknown style param', { style: { id: 'tone', params: { size: 3 } } }, 'style.params.size'],
    ['unknown adjustment', { adjust: { glow: 1 } }, 'adjust.glow'],
    ['unknown top field', { frame: 1 }, 'frame'],
    ['unknown color field', { color: { paper: '#000' } }, 'color.paper'],
    ['inherited name', { style: JSON.parse('{"id":"tone","params":{"__proto__":1}}') }, 'style.params.__proto__'],
    ['number too large', { style: { id: 'tone', params: { columns: 321 } } }, 'style.params.columns'],
    ['number too small', { adjust: { lift: -2 } }, 'adjust.lift'],
    ['not a whole number', { style: { id: 'tone', params: { columns: 90.5 } } }, 'style.params.columns'],
    ['not a number', { faceDetail: Number.NaN }, 'faceDetail'],
    ['unknown choice', { style: { id: 'tone', params: { mark: 'dot' } } }, 'style.params.mark'],
    ['not a boolean', { style: { id: 'tone', params: { invert: 1 } } }, 'style.params.invert'],
    ['not a color', { style: { id: 'tone', params: { tint: 'red' } } }, 'style.params.tint'],
    ['text too long', { style: { id: 'tone', params: { characters: 'x'.repeat(65) } } }, 'style.params.characters'],
    ['swatch count', { color: { count: 17 } }, 'color.count'],
    ['backdrop', { backdrop: 'white' }, 'backdrop'],
    ['unknown font', { font: 'arial' }, 'font'],
    ['softness too low', { backdropSoftness: 0.2 }, 'backdropSoftness'],
    ['softness too high', { backdropSoftness: 4.5 }, 'backdropSoftness'],
    ['softness as text', { backdropSoftness: '1' }, 'backdropSoftness'],
    ['backdrop opacity too high', { backdropOpacity: 1.1 }, 'backdropOpacity'],
    ['backdrop opacity below none', { backdropOpacity: -0.1 }, 'backdropOpacity'],
    ['style opacity too high', { styleOpacity: 2 }, 'styleOpacity'],
    ['style opacity that is not a number', { styleOpacity: Number.NaN }, 'styleOpacity'],
    ['unknown blend mode', { blend: 'darken' }, 'blend'],
    ['post param', { post: [{ id: 'spread', params: { radius: 1 } }] }, 'post[0].params.radius'],
    ['repeated effect', { post: [{ id: 'grain' }, { id: 'grain' }] }, 'post[1].id'],
    ['scope of an unscoped effect', { post: [{ id: 'noise', scope: 'subject' }] }, 'post[0].scope'],
    ['seed', { seed: -1 }, 'seed'],
    ['version', { version: 2 }, 'version'],
  ])('names the field of an %s', (_name, changes, field) => {
    const error = rejected(changes)
    expect(error.field).toBe(field)
    expect(error.message).toContain(field)
  })
})

describe('explicit null', () => {
  it.each([
    ['adjust', { adjust: null }],
    ['adjust.lift', { adjust: { lift: null } }],
    ['faceDetail', { faceDetail: null }],
    ['font', { font: null }],
    ['backdropSoftness', { backdropSoftness: null }],
    ['backdropOpacity', { backdropOpacity: null }],
    ['styleOpacity', { styleOpacity: null }],
    ['blend', { blend: null }],
    ['style.params', { style: { id: 'tone', params: null } }],
    ['style.params.columns', { style: { id: 'tone', params: { columns: null } } }],
    ['color', { color: null }],
    ['color.mode', { color: { mode: null } }],
    ['color.background', { color: { background: null } }],
    ['color.ink', { color: { ink: null } }],
    ['color.accent', { color: { accent: null } }],
    ['color.count', { color: { count: null } }],
    ['backdrop', { backdrop: null }],
    ['post', { post: null }],
    ['post[0].scope', { post: [{ id: 'grain', scope: null }] }],
    ['post[0].params', { post: [{ id: 'grain', params: null }] }],
    ['seed', { seed: null }],
  ])('is not a default for %s', (field, changes) => {
    expect(rejected(changes).field).toBe(field)
  })
})

describe('registry', () => {
  it('refuses an id used twice', () => {
    expect(() => createRegistry([toneStyle, toneStyle])).toThrow('tone')
  })
})
