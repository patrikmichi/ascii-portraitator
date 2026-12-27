import { PencilIcon, StarIcon, Trash2Icon } from 'lucide-react'
import { memo, useEffect, useRef, useState } from 'react'
import { Input } from '@/components/ui/input'
import { RadioGroup, RadioGroupCard } from '@/components/ui/radio-group'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Skeleton } from '@/components/ui/skeleton'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import type { Recipe } from '../engine'
import type { Look } from '../looks'
import { categories, categoryOf, shortName, type Category } from './catalog'
import type { Source } from './history'
import { IconButton } from './IconButton'
import type { EditorPhoto } from './photo'
import type { Preset } from './presets'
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
  'size-8 border-0 bg-black/60 text-white opacity-0 group-hover/look:opacity-100 hover:bg-black/80 hover:text-white focus-visible:opacity-100 active:bg-black aria-pressed:bg-black/60 aria-pressed:text-white aria-pressed:opacity-100 pointer-coarse:opacity-100'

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
}

export const Looks = memo(function Looks(props: Props) {
  const { photo, looks, saved, favorites, source, onSelect, onFavorite, onRename, onDelete } = props
  const [category, setCategory] = useState<Category>('All')
  const [query, setQuery] = useState('')

  const matches = (name: string) => name.toLowerCase().includes(query.trim().toLowerCase())
  const listed = looks.filter(
    (look) =>
      matches(look.name) &&
      (category === 'All' || (category === 'Favorites' ? favorites.includes(look.id) : categoryOf(look) === category)),
  )
  const kept = category === 'Favorites' ? saved.filter((preset) => matches(preset.name)) : []
  const chosen = `${source.kind}:${source.id}`
  const slots = [...listed.map((look) => `look:${look.id}`), ...kept.map((preset) => `preset:${preset.id}`)]
  // The buttons of one card are in the tab order, so that the list stays a short walk.
  const tabbed = slots.includes(chosen) ? chosen : slots[0]

  const card = (slot: string, label: string, title: string, recipe: Recipe) => {
    const [kind, id] = slot.split(':') as [Source['kind'], string]
    return (
      <RadioGroupCard
        value={slot}
        label={label}
        title={title}
        // Choosing the selected look again puts its settings back.
        onClick={chosen === slot ? () => onSelect({ kind, id }) : undefined}
      >
        <Picture photo={photo} slot={slot} recipe={recipe} />
      </RadioGroupCard>
    )
  }
  const cell = 'group/look relative min-w-0 narrow:w-[5.75rem] narrow:shrink-0'

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-col">
      <div className="flex shrink-0 flex-col gap-2.5 px-3.5 pt-3.5 pb-2 narrow:px-2.5 narrow:pt-2 narrow:pb-0">
        <Input
          type="search"
          aria-label="Search looks"
          placeholder="Search looks"
          // A filter in force keeps its field, so that it can be cleared.
          className={query ? '' : 'narrow:hidden'}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <ToggleGroup
          aria-label="Categories"
          spacing={1}
          className="w-full flex-wrap narrow:flex-nowrap narrow:overflow-x-auto"
          value={[category]}
          onValueChange={(next) => next[0] && setCategory(next[0] as Category)}
        >
          {categories.map((each) => (
            <ToggleGroupItem key={each} value={each} className="h-7.5 rounded-full px-2.5 font-normal text-muted-foreground pointer-coarse:h-9">
              {each}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>
      <ScrollArea className="min-h-0 flex-1">
        <RadioGroup
          aria-label="Looks"
          className="grid w-full grid-cols-2 gap-x-0.5 gap-y-1 px-2.5 pt-1 pb-4 medium:grid-cols-1 narrow:flex narrow:w-max narrow:pb-2.5"
          value={chosen}
          onValueChange={(slot) => {
            const [kind, id] = (slot as string).split(':') as [Source['kind'], string]
            onSelect({ kind, id })
          }}
        >
          {listed.map((look) => {
            const slot = `look:${look.id}`
            const starred = favorites.includes(look.id)
            return (
              <div key={slot} className={cell}>
                {card(slot, look.name, look.name, look.recipe)}
                <IconButton
                  label={`Favorite ${look.name}`}
                  hint={starred ? 'Remove from favorites' : 'Add to favorites'}
                  aria-pressed={starred}
                  tabIndex={slot === tabbed ? 0 : -1}
                  className={`${overlay} absolute top-2.5 right-2.5`}
                  onClick={() => onFavorite(look.id)}
                >
                  <StarIcon className={starred ? 'fill-current' : ''} />
                </IconButton>
              </div>
            )
          })}
          {kept.map((preset) => {
            const slot = `preset:${preset.id}`
            return (
              <div key={slot} className={cell}>
                {card(slot, shortName(preset.name, 20), preset.name, preset.recipe)}
                <div className="absolute top-2.5 right-2.5 flex gap-1 narrow:top-1.5 narrow:right-1.5">
                  <IconButton
                    label={`Rename ${preset.name}`}
                    hint="Rename"
                    tabIndex={slot === tabbed ? 0 : -1}
                    className={overlay}
                    onClick={() => onRename(preset)}
                  >
                    <PencilIcon />
                  </IconButton>
                  <IconButton
                    label={`Delete ${preset.name}`}
                    hint="Delete"
                    tabIndex={slot === tabbed ? 0 : -1}
                    className={overlay}
                    onClick={() => onDelete(preset)}
                  >
                    <Trash2Icon />
                  </IconButton>
                </div>
              </div>
            )
          })}
        </RadioGroup>
        {!slots.length && (
          <p className="px-3.5 py-2 text-xs text-muted-foreground" role="status">
            {category === 'Favorites' && !query.trim() ? 'Save the current look to find it here.' : 'No looks found.'}
          </p>
        )}
      </ScrollArea>
    </div>
  )
})
