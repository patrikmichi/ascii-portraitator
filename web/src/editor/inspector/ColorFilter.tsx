import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { sameValue, type ParamValue, type PostStep, type Recipe, type Scope } from '../../engine'
import { colorFilterPresets, registry } from '../../effects'
import { ChipRow } from '../ChipRow'
import type { SectionProps } from './context'
import { ParamSetting } from './ParamSetting'
import { ScopeSetting } from './ScopeSetting'
import { colorFilterId, withoutStep, withStep } from './steps'

const effect = registry.post.find((each) => each.id === colorFilterId)!
const usual: PostStep = { id: colorFilterId, scope: 'all', params: Object.fromEntries(effect.params.map((param) => [param.id, param.default])) }
const none = 'none'
const chips = [{ id: none, label: 'None' }, ...colorFilterPresets]

const stepOf = (recipe: Recipe) => recipe.post.find(({ id }) => id === colorFilterId)

/** The colors of the finished picture: named settings, and each of them by itself. */
export function ColorFilter({ recipe, cutout, disabled, bypassed, change, commit }: SectionProps) {
  const step = stepOf(recipe)
  const params = (step ?? usual).params
  const chosen = step
    ? (colorFilterPresets.find((preset) => effect.params.every(({ id }) => sameValue(step.params[id], preset.params[id])))?.id ?? '')
    : none

  const update = (part: (step: PostStep) => Partial<PostStep>, transient?: boolean) =>
    change((now) => {
      const current = stepOf(now) ?? bypassed?.find(({ id }) => id === colorFilterId) ?? usual
      return withStep(now, { ...current, ...part(current) })
    }, transient)
  const set = (id: string, value: ParamValue, transient?: boolean) =>
    update((now) => ({ params: { ...now.params, [id]: value } }), transient)
  const pick = (next: string) =>
    next === none
      ? change((now) => withoutStep(now, colorFilterId))
      : update(() => ({ params: colorFilterPresets.find((preset) => preset.id === next)!.params }))

  return (
    <div className="flex flex-col gap-4">
      <ChipRow chosen={chosen} className="-mx-4">
        <ToggleGroup
          aria-label="Color filter presets"
          spacing={0.5}
          className="w-max flex-nowrap px-4"
          disabled={disabled}
          value={[chosen]}
          onValueChange={(next) => next[0] && pick(next[0] as string)}
        >
          {chips.map(({ id, label }) => (
            <ToggleGroupItem key={id} value={id} className="h-7 shrink-0 rounded-full px-2.5 text-xs font-normal text-muted-foreground aria-pressed:bg-foreground aria-pressed:text-background pointer-coarse:h-9">
              {label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </ChipRow>
      {step && (cutout || step.scope !== 'all') && (
        <ScopeSetting effect={effect.label} value={step.scope} disabled={disabled} onChange={(scope: Scope) => update(() => ({ scope }))} />
      )}
      {effect.params.map((param) => (
        <ParamSetting key={param.id} param={param} value={params[param.id]!} disabled={disabled} onCommit={commit} onChange={set} />
      ))}
    </div>
  )
}
