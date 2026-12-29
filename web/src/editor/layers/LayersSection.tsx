import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { parseRecipe } from '../../effects'
import { blends, groundOf, layersOf, scopes, type Blend, type LayerStatus, type Recipe, type Scope } from '../../engine'
import { backgrounds } from '../background/BackgroundSettings'
import { styleById } from '../catalog'
import type { SectionProps } from '../inspector/context'
import { Group } from '../inspector/Group'
import { NumberSetting } from '../inspector/NumberSetting'
import { SelectSetting } from '../inspector/SelectSetting'
import { LookPicture } from '../LookPicture'
import type { EditorPhoto } from '../photo'
import { changedText, textLabel, textsOf } from '../text/texts'
import { blendOptions } from './blends'
import { Eye, Handle, rowClass, RowMenu } from './RowParts'
import { TextRows } from './TextRows'
import { useReorder } from './useReorder'
import { duplicated, looked, moved, mostLayers, removed, renamed, setLayer, stackOf, titles, within } from './stack'

const areaName: Record<Scope, string> = { all: 'Everything', subject: 'Subject', background: 'Background' }
/** The shorter edge of a row's preview, in CSS pixels. */
const previewEdge = 40

/** What makes a layer new no more once it is changed. */
export const untouched = ({ layer }: LayerStatus): string => JSON.stringify([looked(layer), layer.area, layer.blend, layer.opacity])

/** The layer alone on its own background color, which shows what it draws whatever is around it. */
const alone = (recipe: Recipe, { layer: { style, font, intensity, color } }: LayerStatus): Recipe =>
  parseRecipe({ version: 1, style, font, intensity, color, area: 'all', seed: recipe.seed, adjust: recipe.adjust, faceDetail: recipe.faceDetail })

interface Props extends SectionProps {
  /** The photo as the looks are shown on it. */
  photo: EditorPhoto | undefined
  /** The chosen layer, 0 at the bottom. */
  layer: number
  onLayer(index: number): void
  /** The background's row is the chosen one. */
  behind: boolean
  onBehind(): void
  /** The layer just added, as it was added, which looks like the one it came from. */
  added: { index: number; as: string } | undefined
  /** The photo carries its cutout in its own transparency, which leaves no background to draw on. */
  transparent: boolean
  /** Cuts the person out. Absent while that is on. */
  onCutOut: (() => void) | undefined
  /** The settings of the background, shown while its row is chosen. */
  background: ReactNode
  /** The text chosen instead of a layer or the background. */
  chosenText: number | undefined
  onText(index: number): void
  onDeleteText(index: number): void
  /** Opens all the settings of the chosen text. */
  onEditText(): void
}

export function LayersSection({ recipe, cutout, disabled, change, commit, photo, layer, onLayer, behind, onBehind, added, transparent, onCutOut, background, chosenText, onText, onDeleteText, onEditText }: Props) {
  const states = layersOf(recipe, { mask: cutout ? true : undefined })
  const count = states.length
  const names = titles(stackOf(recipe))
  const full = count >= mostLayers
  const rows = useRef<(HTMLButtonElement | null)[]>([])
  const [focus, setFocus] = useState<number>()
  const [renaming, setRenaming] = useState<number>()
  const [announced, setAnnounced] = useState('')
  const hint = useRef<HTMLParagraphElement>(null)

  useEffect(() => {
    if (focus === undefined) return
    rows.current[focus]?.focus()
    setFocus(undefined)
  }, [focus])

  const move = (from: number, to: number) => {
    if (to < 0 || to >= count || to === from) return
    change((now) => moved(now, from, to))
    onLayer(to)
    setAnnounced(`${names[from]} moved to ${to + 1} of ${count}`)
  }
  const keys = (event: KeyboardEvent, index: number) => {
    if (!event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return
    event.preventDefault()
    // Up the list is up the stack.
    const to = index + (event.key === 'ArrowUp' ? 1 : -1)
    move(index, to)
    if (to >= 0 && to < count) setFocus(to)
  }
  const remove = (index: number) => {
    change((now) => removed(now, index))
    // The one above takes its place in the list, else the one below.
    const next = Math.min(index, count - 2)
    onLayer(next)
    setAnnounced(`${names[index]} deleted`)
  }

  const { row, handle, lifted } = useReorder(count, disabled, move)
  const text = chosenText === undefined ? undefined : textsOf(recipe)[chosenText]

  const chosen = states[Math.min(layer, count - 1)]!
  const fresh = added?.index === chosen.index && added.as === untouched(chosen)
  const noted = fresh && !behind
  // Where the list fills the panel, the note would be out of sight below it.
  useEffect(() => {
    if (!noted) return
    // The panel alone scrolls: `scrollIntoView` would move the page around it too, and on a phone
    // the panel can reach below the window.
    const view = hint.current!.closest('[data-slot="scroll-area-viewport"]')!
    const below = hint.current!.getBoundingClientRect().bottom - Math.min(view.getBoundingClientRect().bottom, innerHeight)
    if (below > 0) view.scrollTop += below + 8
  }, [noted])
  const area = cutout || chosen.layer.area === 'background' ? chosen.layer.area : 'all'
  const tune = (part: Partial<Recipe>, transient?: boolean) => change((now) => within(now, chosen.index, (view) => ({ ...view, ...part })), transient)

  return (
    <>
      <Group>
        <TextRows recipe={recipe} disabled={disabled} change={change} chosen={chosenText} onChoose={onText} onDelete={onDeleteText} announce={setAnnounced} />
        <ul aria-label="Layers" className="-mx-2 flex flex-col">
          {states.toReversed().map((status) => {
            const { index, omitted } = status
            const title = names[index]!
            const picked = !behind && !text && index === chosen.index
            return (
              <li key={index} {...row(index)}>
                <div className={rowClass(picked, lifted(index))}>
                  <Handle movable={count > 1} {...handle(index)} />
                  {renaming === index ? (
                    <Input
                      autoFocus
                      aria-label="Layer name"
                      maxLength={40}
                      defaultValue={status.layer.name ?? ''}
                      placeholder={styleById(status.layer.style.id).label}
                      className="my-1.5 h-9 flex-1"
                      onBlur={(event) => {
                        const name = event.target.value.trim()
                        change((now) => renamed(now, index, name))
                        setRenaming(undefined)
                      }}
                      onKeyDown={(event) => {
                        if (event.key === 'Escape') event.currentTarget.value = status.layer.name ?? ''
                        if (event.key !== 'Enter' && event.key !== 'Escape') return
                        event.preventDefault()
                        event.currentTarget.blur()
                        setFocus(index)
                      }}
                    />
                  ) : (
                    <button
                      ref={(row) => void (rows.current[index] = row)}
                      type="button"
                      aria-pressed={picked}
                      aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
                      disabled={disabled}
                      onClick={() => onLayer(index)}
                      onKeyDown={(event) => keys(event, index)}
                      className="flex min-w-0 flex-1 items-center gap-2.5 rounded-md py-1 pl-0.5 text-left"
                    >
                      <span className={`size-10 shrink-0 overflow-hidden rounded-md border bg-muted ${omitted ? 'opacity-40' : ''}`}>
                        <LookPicture photo={photo} edge={previewEdge} slot={previewSlot(recipe, status)} recipe={alone(recipe, status)} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className={`block truncate text-sm ${omitted ? 'text-muted-foreground' : ''}`} title={title}>
                          {title}
                        </span>
                        <span className="block truncate text-xs text-muted-foreground">{described(status, cutout)}</span>
                      </span>
                    </button>
                  )}
                  {omitted === 'no cutout' && onCutOut && (
                    <Button variant="outline" className="h-7 px-2 text-xs" disabled={disabled} onClick={onCutOut}>
                      Cut out
                    </Button>
                  )}
                  <Eye title={title} hidden={status.layer.hidden === true} disabled={disabled} onClick={() => change((now) => setLayer(now, index, { hidden: !status.layer.hidden }))} />
                  <RowMenu
                    title={title}
                    disabled={disabled}
                    full={full}
                    top={index === count - 1}
                    bottom={index === 0}
                    only={count === 1}
                    onRename={() => setRenaming(index)}
                    onDuplicate={() => {
                      change((now) => duplicated(now, index))
                      onLayer(index + 1)
                    }}
                    onUp={() => move(index, index + 1)}
                    onDown={() => move(index, index - 1)}
                    onDelete={() => remove(index)}
                  />
                </div>
              </li>
            )
          })}
          <li className="mt-0.5 border-t pt-1">
            <button
              type="button"
              aria-pressed={behind && !text}
              onClick={onBehind}
              className={`flex w-full items-center gap-2.5 rounded-lg py-1 pl-[1.6rem] text-left ${behind && !text ? 'bg-muted' : 'hover:bg-muted/50'}`}
            >
              <span aria-hidden="true" className="size-10 shrink-0 rounded-md border" style={{ background: swatch(recipe) }} />
              <span className="min-w-0">
                <span className="block text-sm">Background</span>
                <span className="block truncate text-xs text-muted-foreground">{backdropName(recipe)}</span>
              </span>
            </button>
          </li>
        </ul>
        <p role="status" className="sr-only">
          {announced}
        </p>
      </Group>
      {text ? (
        <Group>
          <h4 className="truncate text-xs font-medium" title={textLabel(text)}>
            {textLabel(text)}
          </h4>
          <SelectSetting
            label="Blend mode"
            value={text.blend}
            options={blendOptions}
            disabled={disabled}
            onChange={(blend) => blends.includes(blend as Blend) && change((now) => changedText(now, chosenText!, { blend: blend as Blend }))}
          />
          <NumberSetting
            label="Opacity"
            value={text.opacity}
            initial={1}
            min={0}
            max={1}
            step={0.01}
            disabled={disabled}
            onChange={(opacity, transient) => change((now) => changedText(now, chosenText!, { opacity }), transient)}
            onCommit={commit}
          />
          <Button variant="outline" disabled={disabled} onClick={onEditText}>
            Edit text
          </Button>
        </Group>
      ) : behind ? (
        <Group title="Background">{background}</Group>
      ) : (
        <Group>
          <div>
            <h4 className="truncate text-xs font-medium" title={names[chosen.index]}>
              {names[chosen.index]}
            </h4>
            <p className="text-xs text-muted-foreground">
              Layer {chosen.index + 1} of {count}
            </p>
          </div>
          {fresh && (
            <p ref={hint} role="status" className="rounded-lg bg-muted px-3 py-2 text-xs">
              Choose a look for this layer
            </p>
          )}
          <SelectSetting
            label="Area"
            value={area}
            options={scopes.map((value) => ({ value, label: areaName[value], disabled: !cutout && value !== 'all' }))}
            disabled={disabled || !cutout}
            onChange={(next) => change((now) => setLayer(now, chosen.index, { area: next as Scope }))}
          />
          {!disabled && !cutout && (
            <p className="text-xs text-muted-foreground">
              {transparent ? 'A photo with transparency of its own has no background to draw on.' : 'Cut out the person to give a layer a part of the picture.'}
            </p>
          )}
          <SelectSetting
            label="Blend mode"
            value={chosen.layer.blend}
            options={blendOptions}
            disabled={disabled || (chosen.index === 0 && recipe.backdrop === 'transparent')}
            onChange={(blend) => {
              if (blends.includes(blend as Blend)) tune({ blend: blend as Blend })
            }}
          />
          <NumberSetting
            label="Opacity"
            value={chosen.layer.opacity}
            initial={1}
            min={0}
            max={1}
            step={0.01}
            disabled={disabled}
            onChange={(styleOpacity, transient) => tune({ styleOpacity }, transient)}
            onCommit={commit}
          />
        </Group>
      )}
    </>
  )
}

/** A preview is drawn anew for what the layer draws, not for where it is or how it is laid on. */
const previewSlot = (recipe: Recipe, { layer: { style, font, intensity, color } }: LayerStatus) =>
  `layer ${JSON.stringify([style, font, intensity, color, recipe.seed, recipe.adjust, recipe.faceDetail])}`

function described({ layer, omitted }: LayerStatus, cutout: boolean): string {
  if (omitted === 'hidden') return 'Hidden'
  if (omitted === 'no cutout') return 'Needs a cutout'
  const area = areaName[cutout ? layer.area : 'all']
  const parts = [area, layer.blend !== 'normal' && blendOptions.find(({ value }) => value === layer.blend)!.label, layer.opacity < 1 && `${Math.round(layer.opacity * 100)}%`]
  return parts.filter(Boolean).join(' · ')
}

export const backdropName = ({ backdrop }: Recipe): string => backgrounds.find(({ value }) => value === backdrop)!.label

/** The background as a patch of color, a checkerboard where there is none, and gray for a photo. */
function swatch(recipe: Recipe): string {
  const { backdrop, backdropColor, backdropGradient } = recipe
  if (backdrop === 'color') return backdropColor
  if (backdrop === 'gradient') {
    const { from, to, angle, shape } = backdropGradient
    return shape === 'radial' ? `radial-gradient(${from}, ${to})` : `linear-gradient(${angle}deg, ${from}, ${to})`
  }
  if (backdrop === 'transparent') return 'repeating-conic-gradient(#8884 0 25%, transparent 0 50%) 0 0 / 10px 10px'
  return backdrop === 'palette' ? groundOf(recipe) : 'linear-gradient(135deg, #999, #555)'
}
