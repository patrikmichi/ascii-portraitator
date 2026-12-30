import { RadioGroup, RadioGroupSwatch } from '@/components/ui/radio-group'
import type { Recipe } from '../../engine'
import { swatches, swatchOf, withSwatch } from '../catalog'
import type { SectionProps } from './context'
import { Field } from './Field'

const lookColors = 'conic-gradient(#e66, #ed6, #6c8, #59d, #a6d, #e66)'

/** The look's own colors and the ready palettes beside them. */
export function Swatches({ recipe, own, disabled, change }: Pick<SectionProps, 'recipe' | 'disabled' | 'change'> & { own: Recipe }) {
  return (
    <Field label="Swatches" disabled={disabled}>
      {(ids) => (
        <RadioGroup
          aria-labelledby={ids.label}
          className="flex w-full justify-between gap-1 pt-1"
          disabled={disabled}
          value={swatchOf(recipe, own)}
          onValueChange={(id) => change((now) => withSwatch(now, own, id as string))}
        >
          <RadioGroupSwatch value="look" label="Look colors" color={lookColors} className="size-8" />
          {swatches.map(({ id, label, color }) => (
            <RadioGroupSwatch key={id} value={id} label={label} color={color} className="size-8" />
          ))}
        </RadioGroup>
      )}
    </Field>
  )
}
