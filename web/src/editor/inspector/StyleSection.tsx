import { fonts, type Backdrop, type FontId, type Param, type ParamValue, type Recipe } from '../../engine'
import { styleById } from '../catalog'
import type { SectionProps } from './context'
import { Group } from './Group'
import { NumberSetting } from './NumberSetting'
import { ParamSetting } from './ParamSetting'
import { SelectSetting } from './SelectSetting'

const backgrounds: readonly { value: Backdrop; label: string }[] = [
  { value: 'palette', label: 'Look color' },
  { value: 'transparent', label: 'Transparent' },
  { value: 'blurred', label: 'Blurred photo' },
  { value: 'original', label: 'Original photo' },
]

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
  const setting = (param: Param) => (
    <ParamSetting
      key={`${style.id}.${param.id}`}
      param={param}
      value={recipe.style.params[param.id]!}
      disabled={disabled}
      error={param.type === 'text' ? error : undefined}
      onCommit={commit}
      onChange={(value, transient) => set(param.id, value, transient)}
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
    </>
  )
}
