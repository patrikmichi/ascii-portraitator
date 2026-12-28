import { Switch } from '@/components/ui/switch'
import type { ParamValue, PostEffect, PostStep, Recipe, Scope } from '../../engine'
import { parseRecipe, registry } from '../../effects'
import { needsMask } from '../catalog'
import type { SectionProps } from './context'
import { ParamSetting } from './ParamSetting'
import { Reveal } from './Reveal'
import { SelectSetting } from './SelectSetting'

const scopes = [
  { value: 'all', label: 'All' },
  { value: 'subject', label: 'Subject' },
  { value: 'background', label: 'Background' },
]

/** The list in the one order the effects apply in. */
const withStep = (recipe: Recipe, step: PostStep): Recipe => {
  const steps = [...recipe.post.filter(({ id }) => id !== step.id), step]
  return { ...recipe, post: registry.post.flatMap(({ id }) => steps.find((each) => each.id === id) ?? []) }
}

function EffectRow({ effect, recipe, cutout, disabled, change, commit }: SectionProps & { effect: PostEffect }) {
  const step = recipe.post.find(({ id }) => id === effect.id)
  const toggle = (on: boolean) =>
    change((now) =>
      on
        ? withStep(now, parseRecipe({ ...now, post: [{ id: effect.id }] }).post[0]!)
        : { ...now, post: now.post.filter(({ id }) => id !== effect.id) },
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
              <SelectSetting
                label={`Apply ${effect.label.toLowerCase()} to`}
                value={step.scope}
                options={scopes}
                disabled={disabled}
                onChange={(scope) => update(() => ({ scope: scope as Scope }))}
              />
            )}
            {effect.params.map((param) => (
              <ParamSetting
                key={param.id}
                param={param}
                value={step.params[param.id]!}
                disabled={disabled}
                onCommit={commit}
                onChange={set}
              />
            ))}
          </div>
        )}
      </Reveal>
    </li>
  )
}

export function EffectsSection(props: SectionProps) {
  const { recipe, cutout } = props
  // Without a cutout, the effects drawn from it alone would do nothing. A curve has no control here,
  // so an effect made of curves is listed only to be taken off a look that has it.
  const listed = registry.post.filter(
    (effect) =>
      recipe.post.some(({ id }) => id === effect.id) ||
      ((cutout || !needsMask(effect.id)) && !effect.params.some(({ type }) => type === 'curve')),
  )
  return (
    <ul className="flex flex-col">
      {listed.map((effect) => (
        <EffectRow key={effect.id} effect={effect} {...props} />
      ))}
    </ul>
  )
}
