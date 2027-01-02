import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { Switch } from '@/components/ui/switch'
import { parseRecipe, registry } from '../../effects'
import { loopSeconds, type MotionEffect, type ParamValue, type PostEffect } from '../../engine'
import type { SectionProps } from '../inspector/context'
import { EffectSettings } from '../inspector/EffectSettings'
import { Group } from '../inspector/Group'
import { NumberSetting } from '../inspector/NumberSetting'
import { ParamSetting } from '../inspector/ParamSetting'
import { Reveal } from '../inspector/Reveal'
import { withStep } from '../inspector/steps'
import { stepOf, styleById } from '../catalog'
import { stackOf, titles, within } from '../layers/stack'
import { reducedMotion } from './clock'
import { rateParam, secondsOf, startingRate, withMotionEffect, withSeconds } from './recipe'

export type MotionSettingsProps = SectionProps & {
  /** Something was set moving by hand. */
  onStarted(): void
  /** Without the effects over the picture, where those are set elsewhere. */
  styleOnly?: boolean
}

const perSecond = { suffix: '/s', scale: 1 }

function Speed({ id, effect, value, disabled, onChange, onCommit }: {
  id: string
  effect: MotionEffect | PostEffect | ReturnType<typeof styleById>
  value: number
  disabled: boolean
  onChange(value: number, transient?: boolean): void
  onCommit(): void
}) {
  const param = rateParam(effect.params)!
  const step = stepOf(param)
  return (
    <NumberSetting
      label="Speed"
      unit={perSecond}
      value={value}
      initial={startingRate(id, effect.params)}
      // At 0 it would stand still, which is what its switch is for.
      min={step}
      max={param.max}
      step={step}
      disabled={disabled}
      onChange={onChange}
      onCommit={onCommit}
    />
  )
}

/** A moving effect: its switch, and its speed and settings while it moves. */
function Row({ label, on, disabled, note, onSwitch, children }: {
  label: string
  on: boolean
  disabled: boolean
  note?: string | undefined
  onSwitch(on: boolean): void
  children(): ReactNode
}) {
  const row = useRef<HTMLLIElement>(null)
  const asked = useRef(false)
  useLayoutEffect(() => {
    if (!on || !asked.current) return
    asked.current = false
    row.current!.scrollIntoView({ block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' })
  }, [on])
  return (
    <li ref={row}>
      <label className="group flex min-h-10 cursor-pointer items-center justify-between gap-3 pointer-coarse:min-h-11">
        <span className="flex min-w-0 flex-col">
          <span className={`text-xs font-medium ${on ? 'text-foreground' : 'text-muted-foreground group-hover:text-foreground'}`}>{label}</span>
          {note && <span className="text-[0.6875rem] text-muted-foreground">{note}</span>}
        </span>
        <Switch
          aria-label={label}
          checked={on}
          disabled={disabled}
          onCheckedChange={(next) => {
            asked.current = next
            onSwitch(next)
          }}
        />
      </label>
      <Reveal value={on || undefined}>{() => <div className="mb-4 flex flex-col gap-4 pt-1">{children()}</div>}</Reveal>
    </li>
  )
}

const still = 'On, and standing still'

/** The loop's length and every effect that can move. */
export function MotionSettings({ recipe, bypassed, cutout, disabled, change, commit, onStarted, styleOnly }: MotionSettingsProps) {
  const stack = stackOf(recipe)
  const names = titles(stack)
  const switched = (next: boolean, update: Parameters<SectionProps['change']>[0]) => {
    change(update)
    if (next) onStarted()
  }
  return (
    <>
      <Group>
        <NumberSetting
          label="Loop length"
          unit={{ suffix: 's', scale: 1 }}
          value={secondsOf(recipe)}
          initial={loopSeconds.default}
          min={loopSeconds.min}
          max={loopSeconds.max}
          step={1}
          integer
          disabled={disabled}
          onChange={(seconds, transient) => change((now) => withSeconds(now, seconds), transient)}
          onCommit={commit}
        />
      </Group>
      <ul aria-label="Moving effects" className="flex flex-col px-4 py-1">
        {registry.motion.map((effect) => {
          const step = recipe.motion?.effects.find(({ id }) => id === effect.id)
          const rate = rateParam(effect.params)!
          const set = (id: string, value: ParamValue, transient?: boolean) =>
            change((now) => {
              const current = now.motion?.effects.find((each) => each.id === effect.id)
              return current ? withMotionEffect(now, effect.id, { ...current.params, [id]: value }) : now
            }, transient)
          const moving = step !== undefined && (step.params[rate.id] as number) > 0
          return (
            <Row
              key={effect.id}
              label={effect.label}
              on={moving}
              disabled={disabled}
              onSwitch={(on) =>
                switched(on, (now) => {
                  if (!on) return withMotionEffect(now, effect.id, undefined)
                  const params = parseRecipe({ ...now, motion: { effects: [{ id: effect.id }] } }).motion!.effects[0]!.params
                  return withMotionEffect(now, effect.id, { ...params, [rate.id]: startingRate(effect.id, effect.params) })
                })
              }
            >
              {() =>
                step && (
                  <>
                    <Speed id={effect.id} effect={effect} value={step.params[rate.id] as number} disabled={disabled} onChange={(value, transient) => set(rate.id, value, transient)} onCommit={commit} />
                    {effect.params
                      .filter((param) => !param.motion)
                      .map((param) => (
                        <ParamSetting key={param.id} param={param} value={step.params[param.id]!} disabled={disabled} onChange={set} onCommit={commit} />
                      ))}
                  </>
                )
              }
            </Row>
          )
        })}
        {!styleOnly && registry.post.map((effect) => {
          const rate = rateParam(effect.params)
          if (!rate) return null
          const step = recipe.post.find(({ id }) => id === effect.id)
          const moving = step !== undefined && (step.params[rate.id] as number) > 0
          const set = (value: number, transient?: boolean) =>
            change((now) => {
              const current = now.post.find(({ id }) => id === effect.id)
              return current ? withStep(now, { ...current, params: { ...current.params, [rate.id]: value } }) : now
            }, transient)
          return (
            <Row
              key={effect.id}
              label={effect.label}
              on={moving}
              note={step && !moving ? still : undefined}
              disabled={disabled}
              onSwitch={(on) =>
                switched(on, (now) => {
                  const current =
                    now.post.find(({ id }) => id === effect.id) ??
                    bypassed?.find(({ id }) => id === effect.id) ??
                    parseRecipe({ ...now, post: [{ id: effect.id }] }).post[0]!
                  return withStep(now, { ...current, params: { ...current.params, [rate.id]: on ? startingRate(effect.id, effect.params) : 0 } })
                })
              }
            >
              {() =>
                step && (
                  <>
                    <Speed id={effect.id} effect={effect} value={step.params[rate.id] as number} disabled={disabled} onChange={set} onCommit={commit} />
                    <EffectSettings effect={effect} step={step} recipe={recipe} cutout={cutout} disabled={disabled} change={change} commit={commit} />
                  </>
                )
              }
            </Row>
          )
        })}
        {stack.map((layer, index) => {
          const style = styleById(layer.style.id)
          const rate = rateParam(style.params)
          if (!rate) return null
          const value = layer.style.params[rate.id] as number
          const set = (next: number, transient?: boolean) =>
            change((now) => within(now, index, (view) => ({ ...view, style: { ...view.style, params: { ...view.style.params, [rate.id]: next } } })), transient)
          return (
            <Row
              key={`${index} ${style.id}`}
              label={stack.length > 1 ? `${names[index]}, layer ${index + 1}` : style.label}
              on={value > 0}
              disabled={disabled}
              onSwitch={(on) => {
                set(on ? startingRate(style.id, style.params) : 0)
                if (on) onStarted()
              }}
            >
              {() => <Speed id={style.id} effect={style} value={value} disabled={disabled} onChange={set} onCommit={commit} />}
            </Row>
          )
        })}
      </ul>
    </>
  )
}
