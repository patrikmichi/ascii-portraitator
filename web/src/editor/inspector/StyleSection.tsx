import { ChevronRightIcon } from 'lucide-react'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { fonts, type FontId, type Param } from '../../engine'
import { styleById } from '../catalog'
import type { SectionProps } from './context'
import { ParamSetting } from './ParamSetting'
import { SelectSetting } from './SelectSetting'

const shown = 5

export function StyleSection({ recipe, disabled, change, commit, error }: SectionProps & { error: string | undefined }) {
  const style = styleById(recipe.style.id)
  const primary = style.params.filter((param) => param.primary).slice(0, shown)
  const more = style.params.filter((param) => !primary.includes(param))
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
      {primary.map(setting)}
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
      {more.length > 0 && (
        <Collapsible className="flex flex-col gap-4">
          <CollapsibleTrigger className="group/more flex min-h-(--control) items-center gap-1.5 rounded-md text-xs font-medium text-muted-foreground transition-colors hover:text-foreground">
            <ChevronRightIcon className="size-4 transition-transform group-aria-expanded/more:rotate-90" />
            More settings
          </CollapsibleTrigger>
          <CollapsibleContent className="flex flex-col gap-4">{more.map(setting)}</CollapsibleContent>
        </Collapsible>
      )}
    </div>
  )
}
