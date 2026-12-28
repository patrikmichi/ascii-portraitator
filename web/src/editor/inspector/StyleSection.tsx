import { blends, fonts, type Backdrop, type Blend, type FontId, type Intensity, type Param, type ParamValue, type Recipe } from '../../engine'
import { styleById } from '../catalog'
import type { SectionProps } from './context'
import { Group } from './Group'
import { NumberSetting } from './NumberSetting'
import { ParamSetting } from './ParamSetting'
import { SelectSetting } from './SelectSetting'
import { factor } from './units'

const backgrounds: readonly { value: Backdrop; label: string }[] = [
  { value: 'palette', label: 'Look color' },
  { value: 'transparent', label: 'Transparent' },
  { value: 'blurred', label: 'Blurred photo' },
  { value: 'original', label: 'Original photo' },
]

const blendName: Record<Blend, string> = {
  normal: 'Normal',
  multiply: 'Multiply',
  screen: 'Screen',
  overlay: 'Overlay',
  'soft-light': 'Soft light',
  'color-dodge': 'Color dodge',
  difference: 'Difference',
}
const blendOptions = blends.map((value) => ({ value, label: blendName[value] }))

const intensities = [
  { id: 'brightness', label: 'Brightness', min: -1 },
  { id: 'contrast', label: 'Contrast', min: -1 },
  { id: 'coverage', label: 'Coverage', min: 0 },
] as const

interface Props extends SectionProps {
  /** The look as made. */
  own: Recipe
  error: string | undefined
}

export function StyleSection({ recipe, own, cutout, disabled, change, commit, error }: Props) {
  const style = styleById(recipe.style.id)
  const columns = style.params.find((param) => param.id === 'columns') as { default: number; min: number; max: number }
  const set = (id: string, value: ParamValue, transient?: boolean) =>
    change((now) => ({ ...now, style: { id: now.style.id, params: { ...now.style.params, [id]: value } } }), transient)
  const setIntensity = (part: Partial<Intensity>, transient?: boolean) =>
    change((now) => ({ ...now, intensity: { ...now.intensity, ...part } }), transient)
  const photoBehind = recipe.backdrop === 'blurred' || recipe.backdrop === 'original'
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
      <Group title="Background">
        <SelectSetting
          label="Mode"
          value={recipe.backdrop}
          options={backgrounds}
          disabled={disabled || !cutout}
          onChange={(backdrop) => change((now) => ({ ...now, backdrop: backdrop as Backdrop }))}
        />
        {recipe.backdrop === 'blurred' && (
          <NumberSetting
            label="Softness"
            unit={factor}
            value={recipe.backdropSoftness}
            initial={own.backdropSoftness}
            min={0.25}
            max={4}
            step={0.05}
            disabled={disabled || !cutout}
            onChange={(backdropSoftness, transient) => change((now) => ({ ...now, backdropSoftness }), transient)}
            onCommit={commit}
          />
        )}
        {photoBehind && (
          <NumberSetting
            label="Background opacity"
            value={recipe.backdropOpacity}
            initial={own.backdropOpacity}
            min={0}
            max={1}
            step={0.01}
            disabled={disabled || !cutout}
            onChange={(backdropOpacity, transient) => change((now) => ({ ...now, backdropOpacity }), transient)}
            onCommit={commit}
          />
        )}
        {!disabled && !cutout && <p className="text-xs text-muted-foreground">Cut out the person first.</p>}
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
        {style.params.filter((param) => param.id !== 'columns').map(setting)}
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
          disabled={disabled || recipe.backdrop === 'transparent'}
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
