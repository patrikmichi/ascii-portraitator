/**
 * What of a recipe makes its picture move: the motion effects, the loop's length, and the rates
 * of the styles and effects that have one.
 */
import { parseRecipe, registry, stylesIn } from '../../effects'
import { isGraph, isMerged, loopSeconds, secondsIn, type Picturable, type MotionStep, type Param, type Params, type PostStep, type Recipe } from '../../engine'
import { motions, type Look } from '../../looks'
import { stackOf, within } from '../layers/stack'
import { withStep } from '../inspector/steps'

/** Frames a second of the preview, which the time track steps by. */
export const previewFps = 24

/** The speed an effect or style starts to move at, where its own default is standing still. */
const speeds: Record<string, number> = {
  crt: 0.66,
  glitch: 6,
  vhs: 12,
  wave: 0.66,
  'light-leak': 0.33,
  grain: 12,
  'falling-code': 0.66,
}

export const rateParam = (params: readonly Param[]) => params.find((param) => param.motion) as (Param & { type: 'number' }) | undefined

export const startingRate = (id: string, params: readonly Param[]): number => speeds[id] ?? rateParam(params)!.default

const postRate = ({ id, params }: PostStep): number => {
  const param = rateParam(registry.post.find((effect) => effect.id === id)!.params)
  return param ? (params[param.id] as number) : 0
}

const styleRate = ({ id, params }: Recipe['style']): number => {
  const param = rateParam(registry.styles.find((effect) => effect.id === id)!.params)
  return param ? (params[param.id] as number) : 0
}

const motionRate = ({ id, params }: MotionStep): number => params[rateParam(registry.motion.find((effect) => effect.id === id)!.params)!.id] as number

const lookMoves = (recipe: Recipe): boolean =>
  (recipe.motion?.effects.some((step) => motionRate(step) > 0) ?? false) ||
  recipe.post.some((step) => postRate(step) > 0) ||
  stackOf(recipe).some((layer) => !layer.hidden && styleRate(layer.style) > 0)

/** The effects over pictures already drawn. */
const finishing = (picture: Picturable): readonly PostStep[] => {
  if (isGraph(picture)) return picture.nodes.flatMap((node) => (node.type === 'effect' ? [{ id: node.effect, scope: node.scope, params: node.params }] : []))
  return isMerged(picture) ? picture.nodes.flatMap((node) => (node.type === 'merge' ? node.post : [])) : []
}

/** Whether anything in the picture moves. */
export const moves = (picture: Picturable): boolean => stylesIn(picture).some(lookMoves) || finishing(picture).some((step) => postRate(step) > 0)

export const secondsOf = (picture: Picturable): number => (isGraph(picture) ? (picture.seconds ?? loopSeconds.default) : secondsIn(picture))

export const frameCount = (seconds: number, fps = previewFps): number => seconds * fps

/** The frame of the loop that is on screen `time` seconds in. */
export const frameAt = (time: number, seconds: number, fps = previewFps): number => Math.floor(time * fps + 1e-6) % frameCount(seconds, fps)

/** Where in the loop that frame is, as the renderer takes it. */
export const phaseAt = (time: number, seconds: number, fps = previewFps): number => frameAt(time, seconds, fps) / frameCount(seconds, fps)

/** The phase of the picture as it stands: none before it has moved, which draws it still. */
export const shownPhase = (recipe: Picturable, time: number | undefined): number | undefined =>
  time === undefined || !moves(recipe) ? undefined : phaseAt(time, secondsOf(recipe))

export function withMotion(recipe: Recipe, seconds: number, effects: readonly MotionStep[]): Recipe {
  const { motion: _, ...rest } = recipe
  return seconds === loopSeconds.default && !effects.length ? rest : { ...rest, motion: { seconds, effects } }
}

export const withSeconds = (recipe: Recipe, seconds: number): Recipe => withMotion(recipe, seconds, recipe.motion?.effects ?? [])

/** With these settings of a motion effect, or without it. */
export function withMotionEffect(recipe: Recipe, id: string, params: Params | undefined): Recipe {
  const others = (recipe.motion?.effects ?? []).filter((step) => step.id !== id)
  const effects = registry.motion.flatMap((effect) =>
    effect.id !== id ? others.filter((step) => step.id === effect.id) : params ? [{ id, params }] : [],
  )
  return withMotion(recipe, secondsOf(recipe), effects)
}

const rated = <T extends { params: Params }>(step: T, rate: number): T => ({ ...step, params: { ...step.params, rate } })

/** The recipe with every rate where `rate` says, of the effects and styles that have one. */
function rates(recipe: Recipe, post: (step: PostStep) => number, style: (of: Recipe['style'], layer: number) => number): Recipe {
  const steps = recipe.post.map((step) => (postRate(step) === post(step) ? step : rated(step, post(step))))
  return stackOf(recipe).reduce<Recipe>(
    (now, layer, i) => {
      const next = style(layer.style, i)
      return styleRate(layer.style) === next ? now : within(now, i, (view) => ({ ...view, style: rated(view.style, next) }))
    },
    { ...recipe, post: steps },
  )
}

/** The same picture standing still: no motion effects and every rate at 0, the loop's length as it was. */
export const motionless = (recipe: Recipe): Recipe =>
  rates(
    withMotion(recipe, secondsOf(recipe), []),
    () => 0,
    () => 0,
  )

/** `next` with the rates of the effects and styles that `from` has too. */
export const withRatesOf = (next: Recipe, from: Recipe): Recipe =>
  rates(
    next,
    (step) => {
      const found = from.post.find(({ id }) => id === step.id)
      return found ? postRate(found) : postRate(step)
    },
    (style, i) => {
      const found = stackOf(from)[i]?.style
      return found?.id === style.id ? styleRate(found) : styleRate(style)
    },
  )

/**
 * A look picked while the picture moves: one that moves brings its own motion, and one that does
 * not is given the motion that was on. An effect that moved comes with it.
 */
export function keepingMotion(next: Recipe, now: Recipe): Recipe {
  if (moves(next) || !moves(now)) return next
  const carried = now.post.filter((step) => postRate(step) > 0 && !next.post.some(({ id }) => id === step.id))
  const whole = carried.reduce(withStep, next)
  return parseRecipe(withMotion(withRatesOf(whole, now), secondsOf(now), now.motion?.effects ?? []))
}

/** All that decides how a recipe moves, to compare one with another. */
export const motionOf = (recipe: Recipe): string =>
  JSON.stringify([
    secondsOf(recipe),
    recipe.motion?.effects ?? [],
    recipe.post.flatMap((step) => (postRate(step) ? [[step.id, postRate(step)]] : [])),
    stackOf(recipe).flatMap((layer, i) => (styleRate(layer.style) ? [[i, styleRate(layer.style)]] : [])),
  ])

/** Gives a recipe the motion of another, and nothing else of it but the effects that move. */
export const withMotionOf = (now: Recipe, own: Recipe): Recipe => {
  const still = motionless(now)
  return moves(own) ? keepingMotion(still, own) : withSeconds(still, secondsOf(own))
}

/**
 * As `withMotionOf`, for a look picked on layers: each keeps the rate of its own style, which for a
 * layer that was given the look is the look's.
 */
export const withLayeredMotionOf = (now: Recipe, own: Recipe): Recipe => {
  const stack = stackOf(now)
  return rates(withMotionOf(now, own), postRate, (_, layer) => styleRate(stack[layer]!.style))
}

/** The ready-made motion a recipe moves like, if it was made from one. */
export const readyMade = (recipe: Recipe, source: string): Look | undefined =>
  motions.find((look) => look.id === source && motionOf(look.recipe) === motionOf(recipe))
