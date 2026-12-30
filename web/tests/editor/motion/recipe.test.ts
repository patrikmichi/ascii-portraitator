import { describe, expect, it } from 'vitest'
import { parseRecipe } from '../../../src/effects'
import type { Recipe } from '../../../src/engine'
import { looks, motions } from '../../../src/looks'
import { lookDoc } from '../../../src/editor/catalog'
import { reduce, start } from '../../../src/editor/history'
import { sectionReset } from '../../../src/editor/inspector/sections'
import { added, nextLayer, stackOf, withLook } from '../../../src/editor/layers/stack'
import { createClock } from '../../../src/editor/motion/clock'
import { frameAt, keepingMotion, motionless, motionOf, moves, readyMade, shownPhase, withLayeredMotionOf } from '../../../src/editor/motion/recipe'

const look = (id: string) => looks.find((each) => each.id === id)!.recipe
const motion = (id: string) => motions.find((each) => each.id === id)!.recipe
const step = (recipe: Recipe, id: string) => recipe.post.find((each) => each.id === id)

describe('what moves', () => {
  it('is every ready-made motion and no look of the gallery', () => {
    expect(motions.filter((each) => !moves(each.recipe))).toEqual([])
    expect(looks.filter((each) => moves(each.recipe))).toEqual([])
  })

  it('stands still once every effect and rate is taken off, and keeps the length of the loop', () => {
    for (const { id, recipe } of motions) expect(moves(motionless(recipe)), id).toBe(false)
    expect(motionless(motion('m-braille')).motion).toEqual({ seconds: 4, effects: [] })
  })

  it('is told apart from the look it was made from, until it is changed', () => {
    const made = motion('m-terminal')
    expect(readyMade(made, 'm-terminal')?.id).toBe('m-terminal')
    expect(readyMade(motionless(made), 'm-terminal')).toBeUndefined()
  })
})

describe('a look picked while the picture moves', () => {
  it('is given the motion effects and the loop that were on', () => {
    const next = keepingMotion(look('br-cyan'), motion('m-braille'))
    expect(next.motion).toEqual(motion('m-braille').motion)
    expect(next.style).toEqual(look('br-cyan').style)
  })

  it('is given an effect that moved, at its rate and with its settings', () => {
    const next = keepingMotion(look('br-cyan'), motion('m-signal'))
    expect(step(next, 'glitch')).toEqual(step(motion('m-signal'), 'glitch'))
    // The effect of the look before that stood still stays behind.
    expect(step(next, 'hologram')).toBeUndefined()
  })

  it('brings its own motion where it has one, and is left as it is where nothing moved', () => {
    expect(keepingMotion(motion('m-wave'), motion('m-shimmer'))).toBe(motion('m-wave'))
    const still = look('br-cyan')
    expect(keepingMotion(still, look('a-classic'))).toBe(still)
  })

  it('keeps the motion through the history, while pasted settings replace it', () => {
    const moving = start({ recipe: motion('m-shimmer'), source: { kind: 'look', id: 'm-shimmer' } })
    const doc = lookDoc(looks.find((each) => each.id === 'br-cyan')!)
    expect(moves(reduce(moving, { type: 'apply', doc, keepsMotion: true }).present.recipe)).toBe(true)
    expect(moves(reduce(moving, { type: 'apply', doc }).present.recipe)).toBe(false)
  })
})

describe('a moving look picked for one layer of two', () => {
  const rateOf = (recipe: Recipe, layer: number) => Number(stackOf(recipe)[layer]!.style.params?.rate ?? 0)
  const falling = (rate: number) => parseRecipe({ version: 1, style: { id: 'falling-code', params: { rate } } })
  const below = { 'the same style': falling(1.5), 'another style': look('br-cyan') }

  for (const [moved, id] of [
    ['by its style', 'm-rain'],
    ['by an effect', 'm-signal'],
    ['by a motion effect', 'm-shimmer'],
  ] as const) {
    for (const [kind, under] of Object.entries(below)) {
      for (const layer of [0, 1]) {
        it(`moves ${moved} on layer ${layer + 1} beside ${kind}, and leaves the other as it was`, () => {
          const now = added(under, nextLayer(under, under, false))
          const picked = motion(id)
          const next = withLayeredMotionOf(withLook(now, layer, picked), picked)
          expect(rateOf(next, layer)).toBe(rateOf(picked, 0))
          expect(rateOf(next, 1 - layer)).toBe(rateOf(now, 1 - layer))
          expect(next.motion).toEqual(picked.motion)
          const rated = (recipe: Recipe) => recipe.post.filter(({ params }) => Number(params.rate) > 0).map((each) => [each.id, each.params.rate])
          expect(rated(next)).toEqual(rated(picked))
          expect(moves(next)).toBe(true)
        })
      }
    }
  }
})

describe('resetting', () => {
  const own = motion('m-terminal')
  const faster: Recipe = { ...own, post: own.post.map((each) => (each.id === 'crt' ? { ...each, params: { ...each.params, rate: 2 } } : each)) }

  it('leaves a speed to the animation, whose section puts it back', () => {
    expect(sectionReset('effects', faster, own)).toBeUndefined()
    expect(motionOf(sectionReset('animation', faster, own)!(faster))).toBe(motionOf(own))
  })

  it('keeps the speed when the effects go back to the look', () => {
    const changed: Recipe = { ...faster, post: faster.post.filter((each) => each.id !== 'bloom') }
    const reset = sectionReset('effects', changed, own)!(changed)
    expect(step(reset, 'bloom')).toEqual(step(own, 'bloom'))
    expect(step(reset, 'crt')!.params.rate).toBe(2)
  })

  it('stops what moves where the look stands still', () => {
    const moving = keepingMotion(look('br-cyan'), motion('m-signal'))
    expect(moves(sectionReset('animation', moving, look('br-cyan'))!(moving))).toBe(false)
  })
})

describe('the time of a motion', () => {
  it('passes over the frames a late picture missed, and goes round', () => {
    let now = 1000
    const clock = createClock(() => now)
    expect(clock.time()).toBeUndefined()
    clock.play()
    now += 500
    expect(frameAt(clock.time()!, 3)).toBe(12)
    // However long nothing was drawn, the frame is the one of this moment.
    now += 3000
    expect(frameAt(clock.time()!, 3)).toBe(12)
    clock.pause()
    now += 10_000
    expect(frameAt(clock.time()!, 3)).toBe(12)
    clock.seek(1)
    expect(clock.playing()).toBe(false)
    expect(frameAt(clock.time()!, 3)).toBe(24)
    clock.stop()
    expect(clock.time()).toBeUndefined()
  })

  it('draws the still picture until it has run', () => {
    expect(shownPhase(motion('m-braille'), undefined)).toBeUndefined()
    expect(shownPhase(motion('m-braille'), 1)).toBe(0.25)
    expect(shownPhase(parseRecipe({ version: 1, style: { id: 'ascii' } }), 1)).toBeUndefined()
  })
})
