import { ChevronRightIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { fonts, type Blend, type FontId, type Intensity, type Param, type ParamValue, type Recipe } from '../../engine'
import { blendOptions } from '../layers/blends'
import { styleById } from '../catalog'
import type { SectionProps } from './context'
import { Group } from './Group'
import { NumberSetting } from './NumberSetting'
import { ParamSetting } from './ParamSetting'
import { SelectSetting } from './SelectSetting'

const intensities = [
  { id: 'brightness', label: 'Brightness', min: -1 },
  { id: 'contrast', label: 'Contrast', min: -1 },
  { id: 'coverage', label: 'Coverage', min: 0 },
] as const

interface Props extends SectionProps {
  /** The look as made. */
  own: Recipe
  error: string | undefined
  /** The layer whose settings these are is the bottom one, which a transparent image gives nothing to mix with. */
  bottom: boolean
  background: {
    /** The name of the mode chosen. */
    name: string
    /** Something about the background wants to be looked at. */
    waiting: boolean
    onOpen(): void
  }
}

export function StyleSection({ recipe, own, disabled, change, commit, error, bottom, background }: Props) {
  const style = styleById(recipe.style.id)
  const columns = style.params.find((param) => param.id === 'columns') as { default: number; min: number; max: number }
  const set = (id: string, value: ParamValue, transient?: boolean) =>
    change((now) => ({ ...now, style: { id: now.style.id, params: { ...now.style.params, [id]: value } } }), transient)
  const setIntensity = (part: Partial<Intensity>, transient?: boolean) =>
    change((now) => ({ ...now, intensity: { ...now.intensity, ...part } }), transient)
  const setting = (param: Param) => (
    <ParamSetting
      key={`${style.id}.${param.id}`}
      param={param}
      value={recipe.style.params[param.id]!}
      disabled={disabled}
      error={param.type === 'text' ? error : undefined}
      onCommit={commit}
      onChange={set}
    />
  )
  return (
    <>
      <Group>
        <Button variant="ghost" className="-mx-2 justify-start px-2 font-normal" onClick={background.onOpen}>
          <span className="text-xs text-muted-foreground">Background</span>
          {background.waiting && (
            <>
              <span aria-hidden="true" className="size-2 rounded-full bg-destructive" />
              <span className="sr-only">, needs a look</span>
            </>
          )}
          <span className="ml-auto text-xs text-foreground">{background.name}</span>
          <ChevronRightIcon />
        </Button>
      </Group>
      <Group>
        <NumberSetting
          label="Detail"
          value={recipe.style.params.columns as number}
          initial={own.style.id === style.id ? (own.style.params.columns as number) : columns.default}
          min={columns.min}
          max={columns.max}
          step={1}
          integer
          disabled={disabled}
          onChange={(value, transient) => set('columns', value, transient)}
          onCommit={commit}
        />
        {/* The column count is the Detail setting above. */}
        {style.params.filter((param) => param.id !== 'columns' && !param.motion).map(setting)}
        {style.characters && (
          <SelectSetting
            label="Font"
            value={recipe.font}
            initial={fonts[0].id}
            options={fonts.map(({ id, label }) => ({ value: id, label }))}
            disabled={disabled}
            onChange={(font) => change((now) => ({ ...now, font: font as FontId }))}
          />
        )}
      </Group>
      <Group title="Intensity">
        {intensities.map(({ id, label, min }) => (
          <NumberSetting
            key={id}
            label={label}
            value={recipe.intensity[id]}
            initial={own.intensity[id]}
            min={min}
            max={1}
            step={0.01}
            disabled={disabled}
            onChange={(value, transient) => setIntensity({ [id]: value }, transient)}
            onCommit={commit}
          />
        ))}
      </Group>
      <Group>
        <SelectSetting
          label="Blend mode"
          value={recipe.blend}
          initial={own.blend}
          options={blendOptions}
          disabled={disabled || (bottom && recipe.backdrop === 'transparent')}
          onChange={(blend) => change((now) => ({ ...now, blend: blend as Blend }))}
        />
        <NumberSetting
          label="Style opacity"
          value={recipe.styleOpacity}
          initial={own.styleOpacity}
          min={0}
          max={1}
          step={0.01}
          disabled={disabled}
          onChange={(styleOpacity, transient) => change((now) => ({ ...now, styleOpacity }), transient)}
          onCommit={commit}
        />
      </Group>
    </>
  )
}
