import { allParams, sameValue, withParam, type Params, type ParamValue, type PostEffect } from '../../engine'

/** The radius Bloom takes when it is first given a place, small enough for the place to show. */
const placedRadius = 0.5

/** The effect's settings with one changed as the editor changes it. */
export function withSetting(effect: PostEffect, params: Params, id: string, value: ParamValue): Params {
  const next = withParam(effect.params, params, id, value)
  if (effect.id !== 'bloom' || id !== 'center') return next
  const made = Object.fromEntries(effect.params.map((param) => [param.id, param.default]))
  const now = allParams(effect.params, params)
  // Over the whole picture Bloom looks the same from any place.
  const first = sameValue(now.center, made.center) && !sameValue(value, made.center) && now.area === made.area
  return first ? withParam(effect.params, next, 'area', placedRadius) : next
}
