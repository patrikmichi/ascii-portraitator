import { describe, expect, it } from 'vitest'
import { createRegistry, looksIn, parseRecipe as parse } from '../../src/engine'
import { effects, parsePicture, parseRecipe, registry } from '../../src/effects'
import { buildRecipe } from '../../src/headless/recipe'
import { looks, motions } from '../../src/looks'
import { before } from '../rendering/post/before'

const then = createRegistry(effects.map((effect) => before.find(({ id }) => id === effect.id) ?? effect))

describe('the effects with a place', () => {
  it.each(before.map(({ id }) => id))('%s is written as before it had one', (id) => {
    const written = { version: 1, style: { id: 'ascii' }, post: [{ id }] }
    expect(JSON.stringify(parseRecipe(written))).toBe(JSON.stringify(parse(written, then)))
  })

  it('leave every look and motion written as it was', () => {
    for (const { id, recipe } of [...looks, ...motions]) {
      for (const look of looksIn(recipe)) {
        for (const step of look.post) {
          const given = before.find((each) => each.id === step.id)?.params.map((param) => param.id)
          if (given) expect(Object.keys(step.params), id).toEqual(given)
        }
      }
      expect(parsePicture(JSON.parse(JSON.stringify(recipe))), id).toEqual(recipe)
    }
  })

  it('take their new settings from the command line', () => {
    const set = (effect: string, param: string, value: string) => ({ effect, param, value })
    const sets = [set('bloom', 'center', '0.2,0.8'), set('bloom', 'tint', '#f00'), set('zoom-blur', 'center', '[0, 1]')]
    const post = buildRecipe({ sets }, 'ascii', 400).post
    expect(post.find(({ id }) => id === 'bloom')!.params).toMatchObject({ center: [0.2, 0.8], tint: '#FF0000' })
    expect(post.find(({ id }) => id === 'zoom-blur')!.params).toMatchObject({ center: [0, 1] })
  })

  it.each(['0.5', '0.5,0.5,0.5', 'a,b', '1.2,0', ','])('refuse %s as a place, naming the setting', (value) => {
    expect(() => buildRecipe({ sets: [{ effect: 'bloom', param: 'center', value }] }, 'ascii', 400)).toThrow(/post\[0\]\.params\.center/)
  })

  it('all have their place among the settings of the registry', () => {
    const placed = registry.post.filter(({ params }) => params.some((param) => param.type === 'point'))
    expect(placed.map(({ id }) => id).sort()).toEqual(before.map(({ id }) => id).sort())
  })
})
