import { ClipboardCopyIcon, DownloadIcon, LoaderCircleIcon } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { layersOf, type Photo, type Recipe } from '../../engine'
import { exportSize, isTextStyle, postNotice, textLayer, writesType, type PngSize } from '../../export'
import { SelectSetting } from '../inspector/SelectSetting'
import { SwitchSetting } from '../inspector/SwitchSetting'
import { shortName } from '../catalog'
import { stackOf, titles } from '../layers/stack'
import { copiesPictures, copyBlob, download } from './files'
import { fileName, formats, isPicture, unavailable, type Format } from './formats'
import { produce, type Settings } from './produce'
import { useSettled } from './useSettled'

export interface ExportDialogProps {
  open: boolean
  /** The photo as the preview draws it, with its mask and crop. */
  photo: Photo | undefined
  /** Which opening of a photo it is, what was asked about one going when another takes its place. */
  opening: symbol | undefined
  /** Whether faces or a cutout are still to come, without which a file would not hold what is shown next. */
  pending: boolean
  /** A cutout is on its way, with which the layers behind the person are drawn too. */
  cutting: boolean
  name: string | undefined
  recipe: Recipe
  /** Every branch's recipe, where all of them can be exported at once. */
  branches?: readonly Recipe[] | undefined
  onClose(): void
  announce(message: string): void
}

const sizes = [
  { value: '2k', label: '2K' },
  { value: '4k', label: '4K' },
  { value: 'original', label: 'Original' },
]

type FormProps = Omit<ExportDialogProps, 'open' | 'photo' | 'name' | 'opening'> & { photo: Photo; name: string }

function Form({ photo, pending, cutting, name, recipe, branches, announce, onClose }: FormProps) {
  const [chosen, setFormat] = useState<Format>('png')
  const [size, setSize] = useState<PngSize>('4k')
  /** Chosen with the switch; until then each look keeps its own background. */
  const [choice, setTransparent] = useState<boolean>()
  const transparentOf = (each: Recipe) => choice ?? each.backdrop === 'transparent'
  const transparent = transparentOf(recipe)
  const [webp, setWebp] = useState(false)
  const [running, setRunning] = useState<'download' | 'copy'>()
  const [problem, setProblem] = useState('')
  const work = useRef<AbortController>(undefined)

  const settled = useSettled(photo, pending)

  useEffect(() => void writesType('image/webp').then(setWebp), [])
  useEffect(() => () => work.current?.abort(), [])

  // What the file will be made of, with the cutout that is on its way: it is waited for.
  const awaited = cutting ? { mask: true } : photo
  const several = branches !== undefined && branches.length > 1
  const [all, setAll] = useState(false)
  const chosenRecipes = all && several ? branches : [recipe]
  const refused = (format: Format) => chosenRecipes.map((each) => unavailable(format, each, awaited)).find((reason) => reason !== undefined)
  const format = refused(chosen) ? 'png' : chosen
  const reason = refused('text') ?? refused('svg')
  // The layers a text can be made of, one of which it holds.
  const layers = layersOf(recipe, awaited)
  const textual = layers.filter(({ omitted, layer }) => !omitted && isTextStyle(layer.style.id, layer.style.params))
  const [picked, setLayer] = useState<number>()
  const written = format === 'text' ? textLayer(layers, textual.some(({ index }) => index === picked) ? picked : undefined) : undefined
  const names = titles(stackOf(recipe))
  const clearable = format === 'png' || format === 'webp' || format === 'svg'
  const settings: Settings = { format, size, transparent: clearable && transparent, layer: written?.index }
  const pixels = exportSize(size, photo)
  const whole = chosenRecipes.length > 1
  const file = fileName(name, written?.layer.style.id ?? recipe.style.id, format)
  const sized = isPicture(format) || format === 'svg'
  // The clipboard holds one thing.
  const copy = whole ? undefined : format === 'text' ? 'Copy text' : isPicture(format) && copiesPictures() ? 'Copy picture' : undefined

  const run = async (action: 'download' | 'copy') => {
    const { signal } = (work.current = new AbortController())
    setRunning(action)
    setProblem('')
    try {
      if (action === 'copy') {
        // Not awaited: the clipboard takes what is to come only in the turn of the click.
        const blob = settled(signal).then((latest) => produce(latest, recipe, settings, signal, true))
        await copyBlob(format === 'text' ? 'text/plain' : 'image/png', blob)
      } else if (whole) {
        const latest = await settled(signal)
        for (const [index, each] of chosenRecipes.entries()) {
          // Each branch has layers of its own, of which a text holds the topmost.
          const blob = await produce(latest, each, { ...settings, transparent: clearable && transparentOf(each), layer: undefined }, signal)
          download(blob, fileName(name, each.style.id, format, index + 1))
        }
      } else {
        download(await produce(await settled(signal), recipe, settings, signal), file)
      }
      // A browser may hold back every file but the first until it is allowed, which the page cannot see.
      const sent = whole ? `Started ${chosenRecipes.length} downloads. Allow several downloads if your browser asks.` : 'Export ready'
      const done = action === 'download' ? sent : 'Copied to the clipboard'
      toast.success(done)
      announce(done)
    } catch (error) {
      if (signal.aborted) return
      console.warn('The export failed', error)
      const what = action === 'download' ? 'The file could not be made.' : 'It could not be copied.'
      setProblem(`${what} ${error instanceof Error ? error.message : ''}`)
      toast.error(what)
    } finally {
      if (!signal.aborted) setRunning(undefined)
    }
  }

  const cancel = () => {
    work.current?.abort()
    setRunning(undefined)
  }

  const icon = (action: 'download' | 'copy') =>
    running === action ? <LoaderCircleIcon className="animate-spin" /> : action === 'copy' ? <ClipboardCopyIcon /> : <DownloadIcon />

  return (
    <>
      <DialogHeader>
        <DialogTitle>Export</DialogTitle>
        <DialogDescription className="truncate" title={whole ? undefined : file}>
          {whole ? `${chosenRecipes.length} files, one for each branch` : shortName(file, 44)}
        </DialogDescription>
      </DialogHeader>
      <div className="flex flex-col gap-4">
        {several && (
          <ToggleGroup
            aria-label="Branches"
            className="grid w-full grid-cols-2"
            spacing={1.5}
            variant="outline"
            disabled={running !== undefined}
            value={[all ? 'all' : 'this']}
            onValueChange={(next) => next[0] && setAll(next[0] === 'all')}
          >
            {[
              { value: 'this', label: 'This branch' },
              { value: 'all', label: 'All branches' },
            ].map(({ value, label }) => (
              <ToggleGroupItem key={value} value={value} className="text-muted-foreground aria-pressed:border-foreground">
                {label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        )}
        <div className="flex flex-col gap-2">
          <ToggleGroup
            aria-label="Format"
            className="grid w-full grid-cols-3"
            spacing={1.5}
            variant="outline"
            disabled={running !== undefined}
            value={[format]}
            onValueChange={(next) => next[0] && setFormat(next[0] as Format)}
          >
            {formats
              .filter((each) => each.value !== 'webp' || webp)
              .map((each) => (
                <ToggleGroupItem
                  key={each.value}
                  value={each.value}
                  disabled={refused(each.value) !== undefined}
                  className="text-muted-foreground aria-pressed:border-foreground"
                >
                  {each.label}
                </ToggleGroupItem>
              ))}
          </ToggleGroup>
          {reason && <p className="text-xs text-muted-foreground">{reason}</p>}
        </div>
        {written && !whole && textual.length > 1 && (
          <SelectSetting
            label="Layer"
            value={String(written.index)}
            options={textual.toReversed().map(({ index }) => ({ value: String(index), label: `${index + 1} · ${names[index]}` }))}
            disabled={running !== undefined}
            onChange={(next) => setLayer(Number(next))}
          />
        )}
        {sized && (
          <div className="flex flex-col gap-1.5">
            <SelectSetting label="Size" value={size} options={sizes} disabled={running !== undefined} onChange={(next) => setSize(next as PngSize)} />
            <p className="text-xs text-muted-foreground tabular-nums">
              {pixels.width} × {pixels.height} pixels
            </p>
          </div>
        )}
        {clearable && (
          <SwitchSetting label="Transparent background" checked={transparent} disabled={running !== undefined} onChange={setTransparent} />
        )}
        {format === 'jpg' && chosenRecipes.some((each) => each.backdrop === 'transparent') && (
          <p className="text-xs text-muted-foreground">
            JPG has no transparency, so the transparent background is filled with the look's background color.
          </p>
        )}
        {format === 'svg' && chosenRecipes.some((each) => each.post.length > 0) && <p className="text-xs text-muted-foreground">{postNotice}</p>}
        {format === 'grid' && (
          <p className="text-xs text-muted-foreground">One PNG with this photo in six styles, in the colors of the look.</p>
        )}
        {problem && (
          <p role="alert" className="text-xs text-destructive">
            {problem}
          </p>
        )}
      </div>
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="outline" onClick={running ? cancel : onClose}>
          {running ? 'Cancel' : 'Close'}
        </Button>
        {copy && (
          <Button variant="outline" disabled={running !== undefined} onClick={() => void run('copy')}>
            {icon('copy')}
            {copy}
          </Button>
        )}
        <Button disabled={running !== undefined} onClick={() => void run('download')}>
          {icon('download')}
          Download
        </Button>
      </div>
    </>
  )
}

export function ExportDialog({ open, photo, opening, name, onClose, ...form }: ExportDialogProps) {
  // A photo opened from under the dialog gets a form of its own, which gives up what the last one was making.
  const [shown, setShown] = useState({ opening, turn: 0 })
  if (shown.opening !== opening) setShown({ opening, turn: shown.turn + 1 })
  return (
    <Dialog open={open && photo !== undefined} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
        {photo && name !== undefined && <Form key={shown.turn} {...form} photo={photo} name={name} onClose={onClose} />}
      </DialogContent>
    </Dialog>
  )
}
