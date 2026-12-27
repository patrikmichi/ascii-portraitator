import { PanelLeftCloseIcon, PanelLeftOpenIcon, PencilIcon, SearchIcon, StarIcon, Trash2Icon, XIcon } from 'lucide-react'
import { memo, useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useMedia } from '@/lib/media'
import { RadioGroup, RadioGroupCard } from '@/components/ui/radio-group'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import type { Recipe } from '../engine'
import type { Look } from '../looks'
import { categories, listing, shortName, tabs, type Category, type Listed, type Tab } from './catalog'
import type { Source } from './history'
import { ChipRow } from './ChipRow'
import { IconButton } from './IconButton'
import { looksElsewhere, moveFocus } from './layout'
import type { EditorPhoto } from './photo'
import { loadCollapsed, storeCollapsed, type Preset } from './presets'
import { useThumbnail, type Thumbnail } from './thumbnails'

function Picture({ photo, slot, recipe }: { photo: EditorPhoto | undefined; slot: string; recipe: Recipe }) {
  const drawn = useThumbnail(photo, slot, recipe)
  // While the same photo is drawn anew, for example once it is cut out, the last picture stays.
  const last = useRef<{ image: ImageData; thumbnail: Thumbnail }>(undefined)
  if (photo && drawn) last.current = { image: photo.image, thumbnail: drawn }
  const thumbnail = drawn ?? (last.current?.image === photo?.image ? last.current?.thumbnail : undefined)
  const canvas = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const target = canvas.current
    if (!target || !(thumbnail instanceof ImageData)) return
    target.width = thumbnail.width
    target.height = thumbnail.height
    target.getContext('2d')!.putImageData(thumbnail, 0, 0)
  }, [thumbnail])

  if (thumbnail === 'failed') {
    return <span className="flex size-full items-center justify-center p-1 text-center text-xs">Could not render</span>
  }
  if (!thumbnail) return <Skeleton className="size-full rounded-none" />
  // A portrait's face is above the middle.
  return <canvas ref={canvas} aria-hidden="true" data-thumbnail={slot} className="size-full object-cover object-[50%_30%]" />
}

/** A button over a card's picture, shown on hover, on keyboard focus and on touch screens. */
const overlay =
  'size-7 border-0 bg-black/60 text-white opacity-0 group-hover/look:opacity-100 hover:bg-black/80 hover:text-white focus-visible:opacity-100 active:bg-black aria-pressed:bg-black/60 aria-pressed:text-white aria-pressed:opacity-100 pointer-coarse:size-9 pointer-coarse:opacity-100'

const empty: Record<Tab, string> = {
  Explore: 'No looks found.',
  Favorites: 'Star a look to find it here.',
  Saved: 'Save the current look to find it here.',
}

interface Props {
  photo: EditorPhoto | undefined
  looks: readonly Look[]
  saved: readonly Preset[]
  favorites: readonly string[]
  source: Source
  onSelect(source: Source): void
  onFavorite(id: string): void
  onRename(preset: Preset): void
  onDelete(preset: Preset): void
  /** The panel is about to slide, which makes the stage that many pixels wider, or narrower below zero. */
  onSlide(grow: number): void
}

export const Looks = memo(function Looks(props: Props) {
  const { photo, looks, saved, favorites, source, onSelect, onFavorite, onRename, onDelete, onSlide } = props
  const [tab, setTab] = useState<Tab>('Explore')
  const [category, setCategory] = useState<Category>('All')
  const [query, setQuery] = useState('')
  const [collapsed, setCollapsed] = useState(loadCollapsed)
  // A narrow or short screen has its own place for the looks, which is never collapsed.
  const elsewhere = useMedia(looksElsewhere)
  const folded = collapsed && !elsewhere
  const hide = useRef<HTMLButtonElement>(null)
  const show = useRef<HTMLButtonElement>(null)
  const slider = useRef<HTMLDivElement>(null)
  const rail = useRef<HTMLDivElement>(null)
  /** Set when the user has asked, so that focus follows to the button that asks for the opposite. */
  const toggled = useRef<{ keyboard: boolean }>(undefined)
  const collapse = (next: boolean, keyboard: boolean) => {
    toggled.current = { keyboard }
    const grow = slider.current!.offsetWidth - rail.current!.offsetWidth
    onSlide(next ? grow : -grow)
    setCollapsed(next)
    storeCollapsed(next)
  }
  useEffect(() => {
    if (!toggled.current) return
    moveFocus((collapsed ? show : hide).current!, toggled.current.keyboard)
    toggled.current = undefined
  }, [collapsed])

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
      <div key={slot} className="group/look relative min-w-0 narrow:w-[5.75rem] narrow:shrink-0">
        <RadioGroupCard
          value={slot}
          label={preset ? shortName(name, 20) : name}
          tooltip={name}
          detail={`${category} · ${tag}`}
          // Choosing the selected look again puts its settings back.
          onClick={chosen === slot ? () => onSelect({ kind, id }) : undefined}
        >
          <Picture photo={photo} slot={slot} recipe={recipe} />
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

  return (
    <div className="relative h-full overflow-clip" data-looks-collapsed={folded || undefined}>
      <div ref={slider} className="looks-slide absolute inset-y-0 right-0 w-(--gallery) narrow:w-full short:w-full" inert={folded}>
        {panel()}
      </div>
      <div ref={rail} className="looks-rail absolute inset-y-0 left-0 flex w-(--rail) justify-center pt-2 narrow:hidden short:hidden" inert={!folded}>
        <IconButton ref={show} label="Show looks" onClick={(event) => collapse(false, event.detail === 0)}>
          <PanelLeftOpenIcon />
        </IconButton>
      </div>
    </div>
  )

  function panel() {
    return (
      <Tabs value={tab} onValueChange={(next) => setTab(next as Tab)} className="h-full w-(--gallery) min-w-0 narrow:w-full short:w-full">
        <div className="flex h-12 shrink-0 items-center justify-between pr-2 pl-4 narrow:hidden short:hidden">
          <h2 className="text-[0.9375rem] font-semibold">Looks</h2>
          <IconButton ref={hide} label="Hide looks" leaves onClick={(event) => collapse(true, event.detail === 0)}>
            <PanelLeftCloseIcon />
          </IconButton>
        </div>
        {/* A filter in force keeps its field, so that it can be cleared. */}
        <div className={`relative mx-3 shrink-0 ${query ? 'narrow:mt-2' : 'narrow:hidden'} short:mt-2`}>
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
        <TabsList variant="line" aria-label="Which looks" className="mt-1 shrink-0 px-4">
          {tabs.map((each) => (
            <TabsTrigger key={each} value={each}>
              {each}
            </TabsTrigger>
          ))}
        </TabsList>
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
      </Tabs>
    )
  }
})
