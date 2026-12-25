import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select'
import { fonts, type FontId, type Param } from '../../engine'
import { styleGroups } from '../../effects'
import { styleById, withStyle } from '../catalog'
import type { SectionProps } from './context'
import { Field } from './Field'
import { ParamSetting } from './ParamSetting'
import { SelectSetting } from './SelectSetting'

export function StyleSection({ recipe, disabled, change, commit, error }: SectionProps & { error: string | undefined }) {
  const style = styleById(recipe.style.id)
  const setting = (param: Param) => (
    <ParamSetting
      key={`${style.id}.${param.id}`}
      param={param}
      value={recipe.style.params[param.id]!}
      disabled={disabled}
      error={param.type === 'text' ? error : undefined}
      onCommit={commit}
      onChange={(value, transient) =>
        change((now) => ({ ...now, style: { id: now.style.id, params: { ...now.style.params, [param.id]: value } } }), transient)
      }
    />
  )
  return (
    <div className="flex flex-col gap-4">
      <Field label="Style" disabled={disabled}>
        {(ids) => (
          <Select value={style.id} disabled={disabled} onValueChange={(id) => id !== null && change((now) => withStyle(now, id))}>
            <SelectTrigger aria-labelledby={ids.label} className="w-full">
              <SelectValue>{() => style.label}</SelectValue>
            </SelectTrigger>
            <SelectContent alignItemWithTrigger={false}>
              {styleGroups.map((group) => (
                <SelectGroup key={group.id}>
                  <SelectLabel>{group.label}</SelectLabel>
                  {group.styles.map((id) => (
                    <SelectItem key={id} value={id}>
                      {styleById(id).label}
                    </SelectItem>
                  ))}
                </SelectGroup>
              ))}
            </SelectContent>
          </Select>
        )}
      </Field>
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
    </div>
  )
}
