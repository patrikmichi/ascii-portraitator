import { EyeIcon, EyeOffIcon } from 'lucide-react'
import { useContext, useLayoutEffect, useRef } from 'react'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import type { PostEffect } from '../../engine'
import { parseRecipe, registry } from '../../effects'
import { needsMask } from '../catalog'
import { GuideContext } from '../guides/context'
import { hasGuides } from '../guides/guidesOf'
import type { SectionProps } from './context'
import { EffectSettings } from './EffectSettings'
import { Reveal } from './Reveal'
import { colorFilterId, withoutStep, withStep } from './steps'

function EffectRow({ effect, recipe, cutout, disabled, bypassed, change, commit }: SectionProps & { effect: PostEffect }) {
  const step = recipe.post.find(({ id }) => id === effect.id)
  const row = useRef<HTMLLIElement>(null)
  /** Switched on by hand here, which undo, a look or a project do not. */
  const asked = useRef(false)
  const on = step !== undefined
  const guides = useContext(GuideContext)
  const guided = hasGuides(effect) ? guides : undefined
  const shown = guided?.shown === effect.id
  // The settings open below the switch, which can be below what is in sight.
  useLayoutEffect(() => {
    if (!on || !asked.current) return
    asked.current = false
    const behavior = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
    // Moves nothing that is in sight already, and otherwise as little as shows the most.
    row.current!.scrollIntoView({ block: 'nearest', behavior })
  }, [on])
  const toggle = (next: boolean) => {
    asked.current = next
    if (next) guided?.aim(effect.id)
    change((now) =>
      next
        ? withStep(now, bypassed?.find(({ id }) => id === effect.id) ?? parseRecipe({ ...now, post: [{ id: effect.id }] }).post[0]!)
        : withoutStep(now, effect.id),
    )
  }
  return (
    <li ref={row}>
      <label className="group flex h-10 cursor-pointer items-center justify-between gap-3 pointer-coarse:h-11">
        <span className={`text-xs font-medium ${step ? 'text-foreground' : 'text-muted-foreground group-hover:text-foreground'}`}>{effect.label}</span>
        <Switch aria-label={effect.label} checked={step !== undefined} disabled={disabled} onCheckedChange={toggle} />
      </label>
      <Reveal value={step}>
        {(step) => (
          <div className="mb-4 flex flex-col gap-4 pt-1">
            {guided && (
              <Button
                variant="outline"
                className="self-start pointer-coarse:h-11"
                aria-label={`${shown ? 'Hide' : 'Show'} guides of ${effect.label}`}
                onClick={() => (shown ? guided.hide() : guided.show(effect.id))}
              >
                {shown ? <EyeOffIcon /> : <EyeIcon />}
                {shown ? 'Hide guides' : 'Show guides'}
              </Button>
            )}
            {/* Working on an effect's settings brings its handles onto the picture. */}
            <div className="contents" onPointerDownCapture={() => guided?.aim(effect.id)} onFocusCapture={() => guided?.aim(effect.id)}>
              <EffectSettings effect={effect} step={step} recipe={recipe} cutout={cutout} disabled={disabled} change={change} commit={commit} />
            </div>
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
