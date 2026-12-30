import type { Param, Params } from './effect'

/** How long a loop lasts, in whole seconds, when a recipe does not say. */
export const loopSeconds = { default: 3, min: 1, max: 10 } as const

/** Where a moving effect is in its loop. All zero draws the still picture. */
export type Time = {
  /** How far into its current repeat, 0 to below 1, for what moves smoothly. */
  u_cycle: number
  /** Which repeat, a whole number, for what changes at random. */
  u_step: number
  /** How far into the whole loop, 0 to below 1. */
  u_loop: number
  /** 1 while the effect moves, for what only a moving picture has. */
  u_moving: number
}

export const still: Time = { u_cycle: 0, u_step: 0, u_loop: 0, u_moving: 0 }

/**
 * The time of an effect at `phase` of a loop of `seconds`. Its rate a second becomes the nearest
 * whole number of repeats a loop, at least one, so that the loop's end is its beginning.
 */
export function timeOf(schema: readonly Param[], params: Params, phase: number | undefined, seconds: number): Time {
  const param = schema.find((each) => each.motion)
  const rate = param ? (params[param.id] as number) : 0
  if (phase === undefined || !rate) return still
  const repeats = Math.max(1, Math.round(rate * seconds))
  const loop = phase - Math.floor(phase)
  // A repeat that starts at a frame must not fall short of it by the rounding of the division.
  const turns = loop * repeats + 1e-9
  return { u_cycle: Math.max(0, turns - Math.floor(turns) - 1e-9), u_step: Math.floor(turns) % repeats, u_loop: loop, u_moving: 1 }
}
