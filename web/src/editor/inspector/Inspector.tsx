import { BookmarkPlusIcon, ChevronRightIcon } from 'lucide-react'
import { memo, useEffect, useState, type ReactNode } from 'react'
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { RadioGroup, RadioGroupSwatch } from '@/components/ui/radio-group'
import { ScrollArea } from '@/components/ui/scroll-area'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import type { Backdrop, Recipe } from '../../engine'
import { styleById, swatches, swatchOf, withSwatch } from '../catalog'
import { AdjustSection } from './AdjustSection'
import { ColorSection } from './ColorSection'
import type { SectionProps } from './context'
import { EffectsSection } from './EffectsSection'
import { Field } from './Field'
import { NumberSetting } from './NumberSetting'
import { StyleSection } from './StyleSection'
import { percent } from './units'

const backgrounds: readonly { value: Backdrop; label: string }[] = [
  { value: 'palette', label: 'Look color' },
  { value: 'transparent', label: 'Transparent' },
  { value: 'blurred', label: 'Blurred photo' },
  { value: 'original', label: 'Original photo' },
]

const lookColors = 'conic-gradient(#e66, #ed6, #6c8, #59d, #a6d, #e66)'

interface Props extends SectionProps {
  /** The name of the look the settings started from. */
  name: string
  /** That look as made. */
  own: Recipe
  /** How strong the effects are, in percent. */
  strength: number
  onStrength(value: number, transient?: boolean): void
  faces: number | undefined
  /** Why the style's settings cannot be drawn. */
  styleError: string | undefined
  onSave(): void
  /** The settings of the crop and the cutout. */
  framing: ReactNode
}

export const Inspector = memo(function Inspector(props: Props) {
  const { name, own, strength, onStrength, faces, styleError, onSave, framing, ...section } = props
  const { recipe, cutout, disabled, change, commit } = section
  const [more, setMore] = useState(false)
  const [groups, setGroups] = useState<unknown[]>([])
  const style = styleById(recipe.style.id)
  const columns = style.params.find((param) => param.id === 'columns') as { default: number; min: number; max: number }

  // An explanation of why nothing is drawn has to be in sight.
  useEffect(() => {
    if (!styleError) return
    setMore(true)
    setGroups((open) => (open.includes('style') ? open : [...open, 'style']))
  }, [styleError])

  const content = [
    { id: 'style', title: 'Style', body: <StyleSection {...section} error={styleError} /> },
    { id: 'colors', title: 'Custom colors', body: <ColorSection {...section} /> },
    { id: 'effects', title: 'Effects', body: <EffectsSection {...section} /> },
    { id: 'adjust', title: 'Photo adjustments', body: <AdjustSection {...section} faces={faces} /> },
  ]

  return (
    <ScrollArea className="h-full">
      <div className="flex flex-col gap-5.5 p-4.5 short:gap-4 short:p-3.5">
        <h2 className="text-[1.0625rem] leading-tight font-semibold">{name}</h2>
        <NumberSetting
          label="Detail"
          value={recipe.style.params.columns as number}
          initial={own.style.id === style.id ? (own.style.params.columns as number) : columns.default}
          min={columns.min}
          max={columns.max}
          step={1}
          integer
          disabled={disabled}
          onChange={(value, transient) =>
            change((now) => ({ ...now, style: { id: now.style.id, params: { ...now.style.params, columns: value } } }), transient)
          }
          onCommit={commit}
        />
        <Field label="Colors" disabled={disabled}>
          {(ids) => (
            <RadioGroup
              aria-labelledby={ids.label}
              className="flex w-full flex-wrap gap-2"
              disabled={disabled}
              value={swatchOf(recipe, own)}
              onValueChange={(id) => change((now) => withSwatch(now, own, id as string))}
            >
              <RadioGroupSwatch value="look" label="Look colors" color={lookColors} />
              {swatches.map(({ id, label, color }) => (
                <RadioGroupSwatch key={id} value={id} label={label} color={color} />
              ))}
            </RadioGroup>
          )}
        </Field>
        {recipe.post.length > 0 && (
          <NumberSetting
            label="Effect strength"
            unit={percent}
            value={strength}
            initial={100}
            min={0}
            max={150}
            step={1}
            integer
            disabled={disabled}
            onChange={onStrength}
            onCommit={commit}
          />
        )}
        <Field label="Background" disabled={disabled}>
          {(ids) => (
            <>
              <ToggleGroup
                aria-labelledby={ids.label}
                spacing={1.5}
                className="grid w-full grid-cols-2"
                disabled={disabled || !cutout}
                value={[recipe.backdrop]}
                // Pressing the pressed option again keeps it.
                onValueChange={(next) => next[0] && change((now) => ({ ...now, backdrop: next[0] as Backdrop }))}
              >
                {backgrounds.map((option) => (
                  <ToggleGroupItem
                    key={option.value}
                    value={option.value}
                    className="h-auto min-h-(--control) bg-muted py-1 font-normal whitespace-normal aria-pressed:font-semibold aria-pressed:ring-2 aria-pressed:ring-foreground aria-pressed:ring-inset"
                  >
                    {option.label}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
              {!disabled && !cutout && <p className="text-xs text-muted-foreground">Cut out the person first.</p>}
            </>
          )}
        </Field>
        <Collapsible className="border-t pt-2">
          <CollapsibleTrigger className="group/more flex min-h-(--control) w-full items-center gap-1.5 rounded-md text-sm font-medium">
            <ChevronRightIcon className="size-4 transition-transform group-aria-expanded/more:rotate-90" />
            Crop and cutout
          </CollapsibleTrigger>
          <CollapsibleContent className="flex flex-col gap-3.5 pt-2">{framing}</CollapsibleContent>
        </Collapsible>
        <Collapsible open={more} onOpenChange={setMore} className="-mt-3.5 border-t pt-2 short:-mt-2">
          <CollapsibleTrigger className="group/more flex min-h-(--control) w-full items-center gap-1.5 rounded-md text-sm font-medium">
            <ChevronRightIcon className="size-4 transition-transform group-aria-expanded/more:rotate-90" />
            More settings
          </CollapsibleTrigger>
          <CollapsibleContent>
            <Accordion multiple value={groups} onValueChange={setGroups}>
              {content.map(({ id, title, body }) => (
                <AccordionItem key={id} value={id}>
                  <AccordionTrigger>{title}</AccordionTrigger>
                  <AccordionContent>{body}</AccordionContent>
                </AccordionItem>
              ))}
            </Accordion>
            <Button variant="outline" className="mt-3 w-full" disabled={disabled} onClick={onSave}>
              <BookmarkPlusIcon />
              Save look
            </Button>
          </CollapsibleContent>
        </Collapsible>
      </div>
    </ScrollArea>
  )
})
