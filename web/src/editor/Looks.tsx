import { ListFilterIcon, PanelLeftCloseIcon, PanelLeftOpenIcon, PencilIcon, SearchIcon, StarIcon, Trash2Icon, XIcon } from 'lucide-react'
import { memo, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { useMedia } from '@/lib/media'
import { RadioGroup, RadioGroupCard } from '@/components/ui/radio-group'
import { ScrollArea } from '@/components/ui/scroll-area'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import type { Look } from '../looks'
import { categories, listing, shortName, tabs, type Category, type Listed, type Tab } from './catalog'
import type { Source } from './history'
import { ChipRow } from './ChipRow'
import { lookType } from './flow/drag'
import { IconButton } from './IconButton'
import { looksElsewhere, moveFocus } from './layout'
import { slide } from './slide'
import type { EditorPhoto } from './photo'
import { loadCollapsed, storeCollapsed, type Preset } from './presets'
import { LookPicture } from './LookPicture'

/** A button over a card's picture, shown on hover, on keyboard focus and on touch screens. */
const overlay =
  'size-7 border-0 bg-black/60 text-white opacity-0 group-hover/look:opacity-100 hover:bg-black/80 hover:text-white focus-visible:opacity-100 active:bg-black aria-pressed:bg-black/60 aria-pressed:text-white aria-pressed:opacity-100 pointer-coarse:size-9 pointer-coarse:opacity-100'

const empty: Record<Tab, string> = {
  Explore: 'No looks found.',
  Favorites: 'Star a look to find it here.',
  Saved: 'Save the current look to find it here.',
}

const shelves = [
  { value: 'looks', label: 'Looks' },
  { value: 'effects', label: 'Effects' },
] as const

interface Props {
  photo: EditorPhoto | undefined
  looks: readonly Look[]
  saved: readonly Preset[]
  favorites: readonly string[]
  source: Source
  onSelect(source: Source): void
  /** A look was picked for good, not only passed with the arrow keys. */
  onPick(keyboard: boolean): void
  onFavorite(id: string): void
  onRename(preset: Preset): void
  onDelete(preset: Preset): void
  /** The effects beside the looks, where both can be dragged onto the graph. */
  effects?: ReactNode
}

export const Looks = memo(function Looks(props: Props) {
  const { photo, looks, saved, favorites, source, onSelect, onPick, onFavorite, onRename, onDelete, effects } = props
  const [tab, setTab] = useState<Tab>('Explore')
  const [category, setCategory] = useState<Category>('All')
  const [query, setQuery] = useState('')
  const [shelf, setShelf] = useState<'looks' | 'effects'>('looks')
  // A narrow or short screen has its own place for the looks, which is never collapsed.
  const elsewhere = useMedia(looksElsewhere)
  const hide = useRef<HTMLButtonElement>(null)
  const show = useRef<HTMLButtonElement>(null)
  const root = useRef<HTMLDivElement>(null)
  const slider = useRef<HTMLDivElement>(null)
  const rail = useRef<HTMLDivElement>(null)
  // Kept beside React and put on the page by hand, so that opening and closing draws nothing anew.
  const [collapsed] = useState(() => ({ current: loadCollapsed() }))
  const apply = () => {
    const folded = collapsed.current && !matchMedia(looksElsewhere).matches
    root.current!.toggleAttribute('data-looks-collapsed', folded)
    slider.current!.inert = folded
    rail.current!.inert = !folded
  }
  useLayoutEffect(apply, [elsewhere])
  const collapse = (next: boolean, keyboard: boolean) => {
    slide(() => {
      collapsed.current = next
      apply()
    })
    storeCollapsed(next)
    moveFocus((next ? show : hide).current!, keyboard)
  }

  const groups = listing({ tab, category, query, looks, saved, favorites })
  const chosen = `${source.kind}:${source.id}`
  const slots = groups.flatMap((group) => group.items.map((item) => `${item.kind}:${item.id}`))
  // The buttons of one card are in the tab order, so that the list stays a short walk.
  const tabbed = slots.includes(chosen) ? chosen : slots[0]

  const card = ({ kind, id, name, recipe, category, tag }: Listed) => {
    const slot = `${kind}:${id}`
    const starred = favorites.includes(id)
    const preset = kind === 'preset' ? saved.find((each) => each.id === id)! : undefined
    return (
      <div
        key={slot}
        className="group/look relative min-w-0 narrow:w-[5.75rem] narrow:shrink-0"
        draggable={effects !== undefined}
        onDragStart={(event) => event.dataTransfer.setData(lookType, slot)}
      >
        <RadioGroupCard
          value={slot}
          label={preset ? shortName(name, 20) : name}
          tooltip={name}
          detail={`${category} · ${tag}`}
          onClick={(event) => {
            // Choosing the selected look again puts its settings back.
            if (chosen === slot) onSelect({ kind, id })
            onPick(event.detail === 0)
          }}
          // A radio takes Space only, and Enter picks a look too.
          onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.click()}
        >
          <LookPicture photo={photo} slot={slot} recipe={recipe} />
        </RadioGroupCard>
        <div className="absolute top-2 right-2 flex gap-1">
          {preset ? (
            <>
              <IconButton label={`Rename ${name}`} hint="Rename" tabIndex={slot === tabbed ? 0 : -1} className={overlay} onClick={() => onRename(preset)}>
                <PencilIcon />
              </IconButton>
              <IconButton label={`Delete ${name}`} hint="Delete" tabIndex={slot === tabbed ? 0 : -1} className={overlay} onClick={() => onDelete(preset)}>
                <Trash2Icon />
              </IconButton>
            </>
          ) : (
            <IconButton
              label={`Favorite ${name}`}
              hint={starred ? 'Remove from favorites' : 'Add to favorites'}
              aria-pressed={starred}
              tabIndex={slot === tabbed ? 0 : -1}
              className={overlay}
              onClick={() => onFavorite(id)}
            >
              <StarIcon className={starred ? 'fill-current' : ''} />
            </IconButton>
          )}
        </div>
      </div>
    )
  }

  const heading =
    effects === undefined ? (
      <h2 className="text-[0.9375rem] font-semibold">Looks</h2>
    ) : (
      <ToggleGroup aria-label="Looks or effects" spacing={0.5} value={[shelf]} onValueChange={(next) => next[0] && setShelf(next[0] as typeof shelf)}>
        {shelves.map(({ value, label }) => (
          <ToggleGroupItem key={value} value={value} className="h-8 px-2.5 font-semibold text-muted-foreground aria-pressed:text-foreground">
            {label}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    )

  const panel = (
      <div className="flex h-full min-h-0 flex-col w-(--gallery) min-w-0 narrow:w-full short:w-full">
        <div className="flex h-12 shrink-0 items-center justify-between pr-2 pl-4 narrow:hidden short:hidden">
          {heading}
          <IconButton ref={hide} label="Hide looks" leaves onClick={(event) => collapse(true, event.detail === 0)}>
            <PanelLeftCloseIcon />
          </IconButton>
        </div>
        {effects !== undefined && <div className="hidden px-3 pt-2 short:block">{heading}</div>}
        {effects !== undefined && shelf === 'effects' ? (
          effects
        ) : (
          <>
            <div className="mx-3 flex shrink-0 gap-1 narrow:mt-2 short:mt-2">
              <div className="relative min-w-0 flex-1">
                <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  type="search"
                  aria-label="Search looks"
                  placeholder="Search name or tag"
                  className="pr-8 pl-8 [&::-webkit-search-cancel-button]:hidden"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                />
                {query && (
                  <IconButton label="Clear search" size="icon-xs" className="absolute top-1/2 right-1.5 -translate-y-1/2" onClick={() => setQuery('')}>
                    <XIcon />
                  </IconButton>
                )}
              </div>
              <DropdownMenu>
                {/* Grey while the list is narrowed, as the choice itself is out of sight. */}
                <DropdownMenuTrigger
                  render={
                    <IconButton label={`Which looks: ${tab}`} className={`shrink-0 ${tab === 'Explore' ? '' : 'bg-accent text-foreground'}`}>
                      <ListFilterIcon />
                    </IconButton>
                  }
                />
                <DropdownMenuContent align="end">
                  <DropdownMenuRadioGroup aria-label="Which looks" value={tab} onValueChange={(next) => setTab(next as Tab)}>
                    {tabs.map((each) => (
                      <DropdownMenuRadioItem key={each} value={each}>
                        {each}
                      </DropdownMenuRadioItem>
                    ))}
                  </DropdownMenuRadioGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
            <ChipRow chosen={category} className="shrink-0 py-2 narrow:py-1">
              {/* The padding is inside, so that the focus ring of the outer chips is not cut off. */}
              <ToggleGroup
                aria-label="Categories"
                spacing={0.5}
                className="w-max flex-nowrap px-3"
                value={[category]}
                onValueChange={(next) => next[0] && setCategory(next[0] as Category)}
              >
                {categories.map((each) => (
                  <ToggleGroupItem key={each} value={each} className="h-7 shrink-0 rounded-full px-2.5 text-xs font-normal text-muted-foreground aria-pressed:bg-foreground aria-pressed:text-background pointer-coarse:h-9">
                    {each}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </ChipRow>
            <ScrollArea className="min-h-0 flex-1">
              <RadioGroup
                aria-label="Looks"
                className="flex w-full flex-col gap-1 px-2 pb-4 narrow:w-max narrow:flex-row narrow:pb-2"
                value={chosen}
                onValueChange={(slot) => {
                  const [kind, id] = (slot as string).split(':') as [Source['kind'], string]
                  onSelect({ kind, id })
                }}
              >
                {groups.map(({ title, items }) => (
                  <div key={title ?? 'all'} className="contents">
                    {title && <h3 className="sticky top-0 z-10 bg-background px-1 py-2 text-xs font-medium text-muted-foreground narrow:hidden">{title}</h3>}
                    <div className="grid grid-cols-2 gap-x-0.5 gap-y-1 medium:grid-cols-1 narrow:contents">{items.map(card)}</div>
                  </div>
                ))}
              </RadioGroup>
              {!slots.length && (
                <div role="status" className="flex flex-col items-start gap-2 px-4 py-3 text-xs text-muted-foreground">
                  {query || category !== 'All' ? 'No looks found.' : empty[tab]}
                  {query && (
                    <Button variant="outline" className="h-8 text-xs text-foreground" onClick={() => setQuery('')}>
                      Clear search
                    </Button>
                  )}
                </div>
              )}
            </ScrollArea>
          </>
        )}
      </div>
  )

  return (
    <div ref={root} className="relative h-full">
      {/* What is left of the column when the panel is gone, under what slides over it. */}
      <div aria-hidden="true" className="absolute inset-y-0 left-0 z-10 w-[calc(var(--rail)+1px)] border-r bg-background narrow:hidden short:hidden" />
      {/* Where the panels are stacked it stays in the flow, and gives its row the height. */}
      <div
        ref={slider}
        data-slide="shift"
        data-stays
        className="looks-slide absolute inset-y-0 -right-px z-20 w-[calc(var(--gallery)+1px)] border-r bg-background narrow:static narrow:w-full narrow:border-r-0 short:right-0 short:w-full short:border-r-0"
      >
        <div data-fade="0.5" className="looks-content h-full">
          {panel}
        </div>
      </div>
      <div ref={rail} data-fade="0.333" data-stays className="looks-rail absolute inset-y-0 left-0 z-30 flex w-(--rail) justify-center pt-2 narrow:hidden short:hidden">
        <IconButton ref={show} label="Show looks" onClick={(event) => collapse(false, event.detail === 0)}>
          <PanelLeftOpenIcon />
        </IconButton>
      </div>
    </div>
  )
})
