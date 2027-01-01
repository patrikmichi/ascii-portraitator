import { allParams, sameValue, withParam, type Params, type ParamValue, type PostEffect } from '../../engine'

/** The radius Bloom takes when it is first given a place, small enough for the place to show. */
const placedRadius = 0.5

/**
 * The effect's settings with one changed as the editor changes it. A transient change is one of a
 * drag or of a run of keys; any other is typed or reset.
 */
export function withSetting(effect: PostEffect, params: Params, id: string, value: ParamValue, transient?: boolean): Params {
  const next = withParam(effect.params, params, id, value)
  if (effect.id !== 'bloom' || id !== 'center') return next
  const made = Object.fromEntries(effect.params.map((param) => [param.id, param.default]))
  const now = allParams(effect.params, params)
  // Over the whole picture Bloom looks the same from any place.
  const [was, is] = [sameValue(now.center, made.center), sameValue(value, made.center)]
  if (was && !is && now.area === made.area) return withParam(effect.params, next, 'area', placedRadius)
  // Put back where it was made, with the radius the first place gave it, it is as made again.
  if (!transient && is && !was && now.area === placedRadius) return withParam(effect.params, next, 'area', made.area!)
  return next
}
