import { allParams, type ParamValue, type PostEffect, type PostStep } from '../../engine'
import type { SectionProps } from './context'
import { CurveSetting } from './CurveSetting'
import { ParamSetting } from './ParamSetting'
import { ScopeSetting } from './ScopeSetting'
import { withSetting } from './settings'
import { withStep } from './steps'

/** Where one effect applies and all of its settings. */
export function EffectSettings({ effect, step, recipe, cutout, disabled, change, commit }: SectionProps & { effect: PostEffect; step: PostStep }) {
  const update = (part: (step: PostStep) => Partial<PostStep>, transient?: boolean) =>
    change((now) => {
      const current = now.post.find(({ id }) => id === effect.id)
      return current ? withStep(now, { ...current, ...part(current) }) : now
    }, transient)
  const set = (id: string, value: ParamValue, transient?: boolean) =>
    update((now) => ({ params: withSetting(effect, now.params, id, value, transient) }), transient)
  // A rate does nothing on a still picture.
  const params = effect.params.filter((param) => !param.motion)
  const values = allParams(effect.params, step.params)
  return (
    <>
      {effect.scoped !== false && (cutout || step.scope !== 'all') && (
        <ScopeSetting effect={effect.label} value={step.scope} disabled={disabled} onChange={(scope) => update(() => ({ scope }))} />
      )}
      {params.every(({ type }) => type === 'curve') ? (
        // The channels of one graph.
        <CurveSetting
          params={params}
          values={step.params}
          disabled={disabled}
          histogram={{ recipe, effect: effect.id }}
          onChange={set}
          onCommit={commit}
        />
      ) : (
        params.map((param) => (
          <ParamSetting key={param.id} of={effect.label} param={param} value={values[param.id]!} disabled={disabled} onCommit={commit} onChange={set} />
        ))
      )}
    </>
  )
}
