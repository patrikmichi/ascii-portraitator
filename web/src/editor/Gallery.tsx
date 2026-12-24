import { BookmarkPlusIcon, ShuffleIcon, Trash2Icon } from 'lucide-react'
import { memo, useEffect, useRef, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { RadioGroup, RadioGroupCard } from '@/components/ui/radio-group'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import type { Recipe } from '../engine'
import { styleGroups } from '../effects'
import type { Look } from '../looks'
import { shortName, styleById, styleSample } from './catalog'
import type { Source } from './history'
import { IconButton } from './IconButton'
import type { EditorPhoto } from './photo'
import type { Preset } from './presets'
import { useThumbnail } from './thumbnails'

export type Tab = 'looks' | 'styles' | 'presets'

/** Two columns beside the canvas, one row under it. */
const grid = 'flex w-max gap-1 wide:grid wide:w-full wide:grid-cols-2 wide:gap-x-1 wide:gap-y-2'
const cardWidth = 'w-[5.25rem] shrink-0 wide:w-auto'

interface PictureProps {
  photo: EditorPhoto | undefined
  id: string
  recipe: Recipe
  version: string | undefined
}

function Picture({ photo, id, recipe, version }: PictureProps) {
  const thumbnail = useThumbnail(photo, id, recipe, version)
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
  return <canvas ref={canvas} aria-hidden="true" data-thumbnail={id} className="size-full object-cover object-[50%_30%]" />
}

function Scroller({ children }: { children: ReactNode }) {
  return (
    <ScrollArea className="min-h-0 wide:flex-1">
      <div className="p-2 pt-1 pb-3 wide:p-3 wide:pt-2">{children}</div>
    </ScrollArea>
  )
}

interface Props {
  tab: Tab
  onTab(tab: Tab): void
  photo: EditorPhoto | undefined
  looks: readonly Look[]
  presets: readonly Preset[]
  source: Source
  /** The settings the style thumbnails take their colors from. */
  recipe: Recipe
  onSelect(source: Source): void
  onShuffle(): void
  onSave(): void
  onDelete(preset: Preset): void
}

interface Entry {
  kind: Source['kind']
  id: string
  label: string
  /** The whole name, where the label is shortened. */
  title?: string
  recipe: Recipe
  /** Changes whenever the picture of this entry does. */
  version?: string
}

export const Gallery = memo(function Gallery(props: Props) {
  const { tab, onTab, photo, looks, presets, source, recipe, onSelect, onShuffle, onSave, onDelete } = props
  const colors = `${JSON.stringify(recipe.color)}:${recipe.font}`
  const chosen = (kind: Source['kind']) => (source.kind === kind ? source.id : '')
  const choose = (kind: Source['kind']) => (id: unknown) => onSelect({ kind, id: id as string })

  const card = ({ kind, id, label, title = label, recipe, version }: Entry) => (
    <RadioGroupCard
      key={id}
      value={id}
      label={label}
      title={title}
      className={cardWidth}
      // Choosing the selected entry again puts its settings back.
      onClick={chosen(kind) === id ? () => onSelect({ kind, id }) : undefined}
    >
      <Picture photo={photo} id={`${kind}:${id}`} recipe={recipe} version={version} />
    </RadioGroupCard>
  )

  const shuffleButton = (className: string) => (
    <Button variant="outline" className={className} onClick={onShuffle}>
      <ShuffleIcon />
      Shuffle
    </Button>
  )

  return (
    <Tabs value={tab} onValueChange={(value) => onTab(value as Tab)} className="h-full min-h-0 min-w-0 gap-0">
      <div className="flex shrink-0 items-center gap-2 p-2 pb-1 wide:p-3 wide:pb-1">
        <TabsList className="min-w-0 flex-1 mid:max-wide:max-w-sm">
          <TabsTrigger value="looks">Looks</TabsTrigger>
          <TabsTrigger value="styles">Styles</TabsTrigger>
          <TabsTrigger value="presets">My presets</TabsTrigger>
        </TabsList>
        {shuffleButton('ml-auto wide:hidden')}
      </div>
      <TabsContent value="looks" className="flex min-h-0 flex-col">
        <Scroller>
          <RadioGroup aria-label="Looks" className={grid} value={chosen('look')} onValueChange={choose('look')}>
            {looks.map((look) => card({ kind: 'look', id: look.id, label: look.name, recipe: look.recipe }))}
          </RadioGroup>
        </Scroller>
      </TabsContent>
      <TabsContent value="styles" className="flex min-h-0 flex-col">
        <Scroller>
          <RadioGroup
            aria-label="Styles"
            className="flex w-max gap-4 wide:w-full wide:flex-col"
            value={chosen('style')}
            onValueChange={choose('style')}
          >
            {styleGroups.map((group) => (
              <div key={group.id} role="group" aria-labelledby={`group-${group.id}`} className="flex flex-col gap-1">
                <h2 id={`group-${group.id}`} className="px-1 text-xs font-medium text-muted-foreground">
                  {group.label}
                </h2>
                <div className={grid}>
                  {group.styles.map((id) =>
                    card({
                      kind: 'style',
                      id,
                      label: styleById(id).label,
                      recipe: styleSample(recipe, id),
                      version: colors,
                    }),
                  )}
                </div>
              </div>
            ))}
          </RadioGroup>
        </Scroller>
      </TabsContent>
      <TabsContent value="presets" className="flex min-h-0 flex-col">
        <Scroller>
          <div className="flex items-start gap-3 wide:flex-col wide:items-stretch">
            <Button
              variant="outline"
              className="max-wide:h-auto max-wide:w-[5.25rem] max-wide:shrink-0 max-wide:flex-col max-wide:self-stretch max-wide:whitespace-normal"
              onClick={onSave}
            >
              <BookmarkPlusIcon />
              Save current look
            </Button>
            {presets.length ? (
              <RadioGroup aria-label="My presets" className={grid} value={chosen('preset')} onValueChange={choose('preset')}>
                {presets.map((preset) => (
                  <div key={preset.id} className={`relative ${cardWidth}`}>
                    {card({
                      kind: 'preset',
                      id: preset.id,
                      label: shortName(preset.name, 14),
                      title: preset.name,
                      recipe: preset.recipe,
                    })}
                    <IconButton
                      label={`Delete preset ${preset.name}`}
                      hint="Delete preset"
                      variant="outline"
                      size="icon-xs"
                      className="absolute top-2 left-2"
                      onClick={() => onDelete(preset)}
                    >
                      <Trash2Icon />
                    </IconButton>
                  </div>
                ))}
              </RadioGroup>
            ) : (
              <p className="max-w-56 py-2 text-xs text-muted-foreground">Save the current look to find it here.</p>
            )}
          </div>
        </Scroller>
      </TabsContent>
      <div className="hidden shrink-0 border-t p-3 wide:block">{shuffleButton('w-full')}</div>
    </Tabs>
  )
})
