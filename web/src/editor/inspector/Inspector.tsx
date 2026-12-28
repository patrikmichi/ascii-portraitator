import { RotateCcwIcon } from 'lucide-react'
import { memo, useEffect, type ReactNode } from 'react'
import { RadioGroup, RadioGroupSwatch } from '@/components/ui/radio-group'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Tabs, TabsContent } from '@/components/ui/tabs'
import { useMedia } from '@/lib/media'
import type { PictureProps } from '../background/BackgroundSettings'
import { contrastProblem, type Tones } from '../background/contrast'
import { ContrastNotice } from '../background/ContrastNotice'
import { styleGroups } from '../../effects'
import type { Recipe } from '../../engine'
import { styleById, swatches, swatchOf, withStyle, withSwatch } from '../catalog'
import { IconButton } from '../IconButton'
import { stackedScreen } from '../layout'
import { AdjustSection } from './AdjustSection'
import { ColorFilter } from './ColorFilter'
import { ColorSection } from './ColorSection'
import { LookColors } from './ColorSetting'
import type { SectionProps } from './context'
import { EffectsSection } from './EffectsSection'
import { Field } from './Field'
import { Group } from './Group'
import { NumberSetting } from './NumberSetting'
import { Rail, sectionName } from './Rail'
import { SearchSelect } from './SearchSelect'
import { sectionReset, sections, type Section } from './sections'
import { colorFilterId } from './steps'
import { StyleSection } from './StyleSection'
import { percent } from './units'

const lookColors = 'conic-gradient(#e66, #ed6, #6c8, #59d, #a6d, #e66)'

const styles = styleGroups.map((group) => ({
  label: group.label,
  items: group.styles.map((id) => ({ value: id, label: styleById(id).label })),
}))

interface Props extends SectionProps {
  section: Section
  onSection(section: Section): void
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
  picture: PictureProps
  tones: Tones
  cutoutSettings: ReactNode
  cropSettings: ReactNode
  /** Puts the whole photo back. Absent while nothing is cropped. */
  onUncrop: (() => void) | undefined
  /** Cuts the person out again, as found. Absent while that is how it is. */
  onResetCutout: (() => void) | undefined
}

interface HeaderProps {
  section: Section
  /** Whether the section's settings differ from the look's. */
  modified: boolean
  style: Recipe['style']['id']
  own: Recipe
  disabled: boolean
  change: SectionProps['change']
  /** Resets a section of the photo, which the look has no settings for. */
  onPhotoReset: (() => void) | undefined
}

/** A section's name and what goes for all of it, which the drag of one of its settings leaves as it is. */
const SectionHeader = memo(function SectionHeader({ section, modified, style, own, disabled, change, onPhotoReset }: HeaderProps) {
  return (
    <div className="flex h-12 shrink-0 items-center gap-1 border-b pr-3 pl-4 short:h-10">
      <h3 className="text-[0.9375rem] font-semibold">{sectionName[section]}</h3>
      {modified && (
        <IconButton
          label={`Reset ${sectionName[section].toLowerCase()} settings`}
          hint="Back to the look's settings"
          size="icon-xs"
          disabled={disabled}
          onClick={() => (onPhotoReset ? onPhotoReset() : change((now) => sectionReset(section, now, own)?.(now) ?? now))}
        >
          <RotateCcwIcon />
        </IconButton>
      )}
      {section === 'style' && (
        <SearchSelect
          label="Style"
          value={style}
          groups={styles}
          disabled={disabled}
          className="ml-auto max-w-40"
          onChange={(id) => change((now) => withStyle(now, id))}
        />
      )}
    </div>
  )
})

export const Inspector = memo(function Inspector(props: Props) {
  const { section, onSection, name, own, strength, onStrength, faces, styleError, picture, tones, cutoutSettings, cropSettings, onUncrop, onResetCutout, ...shared } = props
  const { recipe, disabled, change, commit } = shared

  // An explanation of why nothing is drawn has to be in sight.
  useEffect(() => {
    if (styleError) onSection('style')
  }, [styleError, onSection])

  const problem = contrastProblem(recipe, tones)
  const body: Record<Section, ReactNode> = {
    style: <StyleSection {...shared} own={own} error={styleError} picture={picture} problem={problem} />,
    colors: (
      <>
        <Group>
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
        </Group>
        <Group title="Custom colors">
          <ColorSection {...shared} />
          {!disabled && <ContrastNotice problem={problem} change={change} />}
        </Group>
        <Group title="Color filter">
          <ColorFilter {...shared} />
        </Group>
      </>
    ),
    effects: (
      <>
        {recipe.post.some((step) => step.id !== colorFilterId) && (
          <Group>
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
          </Group>
        )}
        <div className="px-4 py-1">
          <EffectsSection {...shared} />
        </div>
      </>
    ),
    photo: <AdjustSection {...shared} faces={faces} />,
    cutout: <Group>{cutoutSettings}</Group>,
    crop: <Group>{cropSettings}</Group>,
  }

  const effects = recipe.post.filter((step) => step.id !== colorFilterId).length
  const stacked = useMedia(stackedScreen)
  const { background, ink, accent } = recipe.color
  return (
    <LookColors value={accent ? [background, ink, accent] : [background, ink]}>
      <Tabs
        value={section}
        onValueChange={(next) => onSection(next as Section)}
        // The rail turns into a row where the panels are stacked, and the arrow keys with it.
        orientation={stacked ? 'horizontal' : 'vertical'}
        className={`h-full ${stacked ? 'flex-col' : 'flex-row'}`}
      >
        <h2 className="sr-only">{name}</h2>
        <Rail effects={effects} />
        {sections.map((each) => {
          const photoReset = each === 'crop' ? onUncrop : each === 'cutout' ? onResetCutout : undefined
          const reset = photoReset ?? sectionReset(each, recipe, own)
          return (
            // The section before is kept for a frame, inert, and would share the room. Tailwind's
            // `inert:` would hide this one too under anything inert.
            <TabsContent key={each} value={each} className="flex min-w-0 flex-col [&[inert]]:hidden">
              <SectionHeader
                section={each}
                modified={reset !== undefined}
                style={recipe.style.id}
                own={own}
                disabled={disabled}
                change={change}
                onPhotoReset={photoReset}
              />
              <ScrollArea className="min-h-0 flex-1">{body[each]}</ScrollArea>
            </TabsContent>
          )
        })}
      </Tabs>
    </LookColors>
  )
})
