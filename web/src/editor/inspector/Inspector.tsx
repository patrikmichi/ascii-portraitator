import { PlusIcon, RotateCcwIcon } from 'lucide-react'
import { memo, useCallback, useEffect, useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { RadioGroup, RadioGroupSwatch } from '@/components/ui/radio-group'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Tabs, TabsContent } from '@/components/ui/tabs'
import { useMedia } from '@/lib/media'
import { BackgroundSettings, type PictureProps } from '../background/BackgroundSettings'
import type { Tones } from '../background/contrast'
import { ContrastNotice } from '../background/ContrastNotice'
import { parseRecipe, styleGroups } from '../../effects'
import type { Recipe } from '../../engine'
import { styleById, swatches, swatchOf, withStyle, withSwatch } from '../catalog'
import { IconButton } from '../IconButton'
import { backdropName, LayersSection, untouched } from '../layers/LayersSection'
import { added, drawnProblem, mostLayers, nextLayer, stackOf, titles, viewOf, within } from '../layers/stack'
import { stackedScreen } from '../layout'
import type { StyleError } from '../Stage'
import type { EditorPhoto } from '../photo'
import { layersOf, maxTexts } from '../../engine'
import { TextSettings } from '../text/TextSettings'
import { textLabel, textsOf } from '../text/texts'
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
import { SelectSetting } from './SelectSetting'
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
  /** The photo as the looks are shown on it, which the layers' previews are drawn from. */
  photo: EditorPhoto | undefined
  /** The layer that Style and Colors edit, 0 at the bottom. */
  layer: number
  onLayer(index: number): void
  /** The background's row of the layers is the chosen one. */
  behind: boolean
  onBehind(behind: boolean): void
  /** Cuts the person out. Absent while that is on. */
  onCutOut: (() => void) | undefined
  /** The name of the look the settings started from. */
  name: string
  /** That look as made. */
  own: Recipe
  /** How strong the effects are, in percent. */
  strength: number
  onStrength(value: number, transient?: boolean): void
  faces: number | undefined
  /** There is a mask, which a layer drawn on the background needs: transparency of the photo's own gives none. */
  masked: boolean
  /** Why the style's settings cannot be drawn. */
  styleError: StyleError | undefined
  /** The look the gallery marks for the chosen one of several layers, which a new layer starts with. */
  look: Recipe | undefined
  picture: PictureProps
  tones: Tones
  cutoutSettings: ReactNode
  cropSettings: ReactNode
  /** Puts the whole photo back. Absent while nothing is cropped. */
  onUncrop: (() => void) | undefined
  /** Cuts the person out again, as found. Absent while that is how it is. */
  onResetCutout: (() => void) | undefined
  /** The text chosen, whose settings stand in the style's place. */
  chosenText: number | undefined
  /** The picture's width over its height, which the size of a text in it goes by. */
  shape: number
  onText(index: number | undefined): void
  onAddText(): void
  onDeleteText(index: number): void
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
  /** Adds a layer, in the header of the layers. */
  onAdd: (() => void) | undefined
  /** The picture has all the layers it can have. */
  full: boolean
  onAddText: () => void
  /** It has all the texts it can have. */
  textsFull: boolean
}

/** A section's name and what goes for all of it, which the drag of one of its settings leaves as it is. */
const SectionHeader = memo(function SectionHeader({ section, modified, style, own, disabled, change, onPhotoReset, onAdd, full, onAddText, textsFull }: HeaderProps) {
  return (
    <div className="flex h-12 shrink-0 items-center gap-1 border-b pr-3 pl-4 short:h-10">
      <h3 className="text-[0.9375rem] font-semibold">{sectionName[section]}</h3>
      {modified && (
        <IconButton
          // Of the layers section, a look sets the background alone.
          label={`Reset ${section === 'layers' ? 'background' : sectionName[section].toLowerCase()} settings`}
          hint="Back to the look's settings"
          size="icon-xs"
          disabled={disabled}
          onClick={() => (onPhotoReset ? onPhotoReset() : change((now) => sectionReset(section, now, own)?.(now) ?? now))}
        >
          <RotateCcwIcon />
        </IconButton>
      )}
      {onAdd && (
        <div className="ml-auto flex items-center gap-2">
          {full && textsFull && (
            <span id="full" className="text-xs text-muted-foreground">
              Four of each at most
            </span>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger
              render={<Button variant="outline" className="h-8 gap-1 px-2.5" aria-label="Add layer" aria-describedby={full && textsFull ? 'full' : undefined} />}
              disabled={disabled || (full && textsFull)}
            >
              <PlusIcon />
              Add
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-44">
              <DropdownMenuItem disabled={full} onClick={onAdd}>
                Style{full && <span className="ml-auto text-xs text-muted-foreground">Four at most</span>}
              </DropdownMenuItem>
              <DropdownMenuItem disabled={textsFull} onClick={onAddText}>
                Text{textsFull && <span className="ml-auto text-xs text-muted-foreground">Four at most</span>}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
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
  const { section, onSection, name, own, strength, onStrength, faces, styleError, look, picture, tones, cutoutSettings, cropSettings, onUncrop, onResetCutout, masked, shape, chosenText, onText, onAddText, onDeleteText, ...rest } = props
  const { photo, layer: chosen, onLayer, behind, onBehind, onCutOut, ...shared } = rest
  const { recipe, cutout, disabled, change, commit } = shared
  const layers = layersOf(recipe, { mask: masked ? true : undefined })
  const layer = Math.min(chosen, layers.length - 1)
  /** The chosen layer as a recipe of its own, which Style and Colors edit. */
  const view = viewOf(recipe, layer)
  const changeLayer = useCallback<SectionProps['change']>(
    (update, transient) => change((now) => within(now, layer, update), transient),
    [change, layer],
  )
  const onView = { ...shared, recipe: view, change: changeLayer }
  // A layer above the bottom one has its style's own settings to go back to, and the look's colors.
  const ownView = layer
    ? { ...view, style: parseRecipe({ version: 1, style: { id: view.style.id } }).style, intensity: own.intensity, color: own.color, styleOpacity: 1, blend: 'normal' as const }
    : own

  // An explanation of why nothing is drawn has to be in sight.
  useEffect(() => {
    if (!styleError) return
    onSection('style')
    onLayer(styleError.layer)
  }, [styleError?.layer, styleError?.message, onSection])

  const problem = drawnProblem(recipe, tones, masked)
  const names = titles(stackOf(recipe))
  const [fresh, setFresh] = useState<{ index: number; as: string }>()
  const add = useCallback(() => {
    // Made here as well as in the change, to know what the new layer looks like as added.
    const layer = nextLayer(recipe, look ?? own, masked)
    change((now) => added(now, layer))
    const index = stackOf(recipe).length
    setFresh({ index, as: untouched({ index, layer }) })
    onBehind(false)
    onLayer(index)
  }, [recipe, own, look, masked, change, onBehind, onLayer])
  const unchosen = !disabled && recipe.backdrop === 'picture' && !picture.chosen
  const uncut = !disabled && !cutout && recipe.backdrop !== 'palette'
  const openBackground = useCallback(() => {
    onBehind(true)
    onSection('layers')
  }, [onBehind, onSection])
  const body: Record<Section, ReactNode> = {
    style: (
      <StyleSection
        {...onView}
        own={ownView}
        error={styleError?.layer === layer ? styleError.message : undefined}
        bottom={layer === 0}
        background={{ name: backdropName(recipe), waiting: !disabled && (problem !== undefined || unchosen || uncut), onOpen: openBackground }}
      />
    ),
    layers: (
      <LayersSection
        {...shared}
        cutout={masked}
        transparent={cutout && !masked}
        photo={photo}
        layer={layer}
        onLayer={(index) => {
          onText(undefined)
          onBehind(false)
          onLayer(index)
        }}
        behind={behind}
        onBehind={() => {
          onText(undefined)
          onBehind(true)
        }}
        chosenText={chosenText}
        onText={onText}
        onDeleteText={onDeleteText}
        onEditText={() => onSection('style')}
        added={fresh}
        onCutOut={onCutOut}
        background={<BackgroundSettings {...{ recipe, own, cutout, disabled, change, commit, picture, problem }} />}
      />
    ),
    colors: (
      <>
        <Group>
          <Field label="Swatches" disabled={disabled}>
            {(ids) => (
              <RadioGroup
                aria-labelledby={ids.label}
                className="flex w-full justify-between gap-1 pt-1"
                disabled={disabled}
                value={swatchOf(view, own)}
                onValueChange={(id) => changeLayer((now) => withSwatch(now, own, id as string))}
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
          <ColorSection {...onView} />
          {!disabled && layer === problem?.layer && <ContrastNotice problem={problem} change={change} />}
        </Group>
        <Group title={layers.length > 1 ? 'Color filter, whole picture' : 'Color filter'}>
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

  const text = chosenText === undefined ? undefined : textsOf(recipe)[chosenText]
  if (text) body.style = <TextSettings key={chosenText} index={chosenText!} text={text} shape={shape} recipe={recipe} cutout={masked} disabled={disabled} change={change} commit={commit} />

  const effects = recipe.post.filter((step) => step.id !== colorFilterId).length
  const stacked = useMedia(stackedScreen)
  const { background, ink, accent } = view.color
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
          const edited = each === 'style' || each === 'colors'
          const reset = photoReset ?? (edited ? sectionReset(each, view, ownView) : sectionReset(each, recipe, own))
          return (
            // The section before is kept for a frame, inert, and would share the room. Tailwind's
            // `inert:` would hide this one too under anything inert.
            <TabsContent key={each} value={each} className="flex min-w-0 flex-col [&[inert]]:hidden">
              {each === 'style' && text ? (
                <div className="flex h-12 shrink-0 items-center gap-1.5 border-b px-4 short:h-10">
                  <h3 className="truncate text-[0.9375rem] font-semibold" title={textLabel(text)}>
                    Text: {textLabel(text)}
                  </h3>
                  <Button variant="outline" className="ml-auto h-8 px-2.5" onClick={() => onText(undefined)}>
                    Done
                  </Button>
                </div>
              ) : (
              <SectionHeader
                section={each}
                modified={reset !== undefined}
                style={view.style.id}
                own={edited ? ownView : own}
                disabled={disabled}
                change={edited ? changeLayer : change}
                onPhotoReset={photoReset}
                onAdd={each === 'layers' ? add : undefined}
                full={layers.length >= mostLayers}
                onAddText={onAddText}
                textsFull={textsOf(recipe).length >= maxTexts}
              />
              )}
              {edited && !(each === 'style' && text) && layers.length > 1 && (
                <div className="shrink-0 border-b px-4 py-2">
                  <SelectSetting
                    label="Editing layer"
                    value={String(layer)}
                    options={layers.toReversed().map((status) => ({ value: String(status.index), label: `${status.index + 1} · ${names[status.index]}` }))}
                    disabled={disabled}
                    onChange={(next) => onLayer(Number(next))}
                  />
                </div>
              )}
              <ScrollArea className="min-h-0 flex-1">{body[each]}</ScrollArea>
            </TabsContent>
          )
        })}
      </Tabs>
    </LookColors>
  )
})
