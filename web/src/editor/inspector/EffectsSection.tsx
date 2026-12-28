import { Switch } from '@/components/ui/switch'
import type { ParamValue, PostEffect, PostStep } from '../../engine'
import { parseRecipe, registry } from '../../effects'
import { needsMask } from '../catalog'
import type { SectionProps } from './context'
import { CurveSetting } from './CurveSetting'
import { ParamSetting } from './ParamSetting'
import { Reveal } from './Reveal'
import { ScopeSetting } from './ScopeSetting'
import { colorFilterId, withoutStep, withStep } from './steps'

function EffectRow({ effect, recipe, cutout, disabled, change, commit }: SectionProps & { effect: PostEffect }) {
  const step = recipe.post.find(({ id }) => id === effect.id)
  const toggle = (on: boolean) =>
    change((now) =>
      on
        ? withStep(now, parseRecipe({ ...now, post: [{ id: effect.id }] }).post[0]!)
        : withoutStep(now, effect.id),
    )
  const update = (part: (step: PostStep) => Partial<PostStep>, transient?: boolean) =>
    change((now) => {
      const current = now.post.find(({ id }) => id === effect.id)
      return current ? withStep(now, { ...current, ...part(current) }) : now
    }, transient)
  const set = (id: string, value: ParamValue, transient?: boolean) =>
    update((now) => ({ params: { ...now.params, [id]: value } }), transient)

  return (
    <li>
      <label className="group flex h-10 cursor-pointer items-center justify-between gap-3 pointer-coarse:h-11">
        <span className={`text-xs font-medium ${step ? 'text-foreground' : 'text-muted-foreground group-hover:text-foreground'}`}>{effect.label}</span>
        <Switch aria-label={effect.label} checked={step !== undefined} disabled={disabled} onCheckedChange={toggle} />
      </label>
      <Reveal value={step}>
        {(step) => (
          <div className="mb-4 flex flex-col gap-4 pt-1 pl-3">
            {effect.scoped !== false && (cutout || step.scope !== 'all') && (
              <ScopeSetting effect={effect.label} value={step.scope} disabled={disabled} onChange={(scope) => update(() => ({ scope }))} />
            )}
            {effect.params.every(({ type }) => type === 'curve') ? (
              // The channels of one graph.
              <CurveSetting
                params={effect.params}
                values={step.params}
                disabled={disabled}
                histogram={{ recipe, effect: effect.id }}
                onChange={set}
                onCommit={commit}
              />
            ) : (
              effect.params.map((param) => (
                <ParamSetting
                  key={param.id}
                  param={param}
                  value={step.params[param.id]!}
                  disabled={disabled}
                  onCommit={commit}
                  onChange={set}
                />
              ))
            )}
          </div>
        )}
      </Reveal>
    </li>
  )
}

export function EffectsSection(props: SectionProps) {
  const { recipe, cutout } = props
  // Without a cutout, the effects drawn from it alone would do nothing. The color filter is with the colors.
  const listed = registry.post.filter(
    (effect) => effect.id !== colorFilterId && (cutout || !needsMask(effect.id) || recipe.post.some(({ id }) => id === effect.id)),
  )
  return (
    <ul className="flex flex-col">
      {listed.map((effect) => (
        <EffectRow key={effect.id} effect={effect} {...props} />
      ))}
    </ul>
  )
}
