import { ClipboardCopyIcon, DownloadIcon, LoaderCircleIcon, SaveIcon } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import type { Photo, Recipe } from '../../engine'
import { exportSize, postNotice, writesType, type PngSize } from '../../export'
import { SelectSetting } from '../inspector/SelectSetting'
import { SwitchSetting } from '../inspector/SwitchSetting'
import { shortName } from '../catalog'
import { copiesPictures, copyBlob, download } from './files'
import { fileName, formats, isPicture, unavailable, type Format } from './formats'
import { produce, type Settings } from './produce'

export interface ExportDialogProps {
  open: boolean
  /** The photo as the preview draws it, with its mask and crop. */
  photo: Photo | undefined
  name: string | undefined
  recipe: Recipe
  onClose(): void
  announce(message: string): void
  onSaveProject(): Promise<void>
}

const sizes = [
  { value: '2k', label: '2K' },
  { value: '4k', label: '4K' },
  { value: 'original', label: 'Original' },
]

function Form({ photo, name, recipe, announce, onClose, onSaveProject }: Required<Omit<ExportDialogProps, 'open' | 'photo' | 'name'>> & { photo: Photo; name: string }) {
  const [chosen, setFormat] = useState<Format>('png')
  const [size, setSize] = useState<PngSize>('4k')
  const [transparent, setTransparent] = useState(false)
  const [webp, setWebp] = useState(false)
  const [running, setRunning] = useState<'download' | 'copy'>()
  const [saving, setSaving] = useState(false)
  const [problem, setProblem] = useState('')
  const work = useRef<AbortController>(undefined)

  useEffect(() => void writesType('image/webp').then(setWebp), [])
  useEffect(() => () => work.current?.abort(), [])

  const format = unavailable(chosen, recipe.style) ? 'png' : chosen
  const reason = unavailable('text', recipe.style)
  const settings: Settings = { format, size, transparent: transparent && (format === 'png' || format === 'webp') }
  const pixels = exportSize(size, photo)
  const file = fileName(name, recipe.style.id, format)
  const sized = isPicture(format) || format === 'svg'
  const copy = format === 'text' ? 'Copy text' : isPicture(format) && copiesPictures() ? 'Copy picture' : undefined

  const run = async (action: 'download' | 'copy') => {
    const { signal } = (work.current = new AbortController())
    setRunning(action)
    setProblem('')
    try {
      const blob = produce(photo, recipe, settings, signal, action === 'copy')
      if (action === 'download') {
        download(await blob, file)
      } else {
        await copyBlob(format === 'text' ? 'text/plain' : 'image/png', blob)
      }
      const done = action === 'download' ? 'Export ready' : 'Copied to the clipboard'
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

  const save = async () => {
    setSaving(true)
    setProblem('')
    try {
      await onSaveProject()
      toast.success('Project saved')
      announce('Project saved')
    } catch (error) {
      console.warn('The project could not be saved', error)
      setProblem(`The project could not be saved. ${error instanceof Error ? error.message : ''}`)
      toast.error('The project could not be saved.')
    } finally {
      setSaving(false)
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
        <DialogDescription className="truncate" title={file}>
          {shortName(file, 44)}
        </DialogDescription>
      </DialogHeader>
      <div className="flex flex-col gap-4">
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
                  disabled={unavailable(each.value, recipe.style) !== undefined}
                  className="text-muted-foreground aria-pressed:border-foreground"
                >
                  {each.label}
                </ToggleGroupItem>
              ))}
          </ToggleGroup>
          {reason && <p className="text-xs text-muted-foreground">{reason}</p>}
        </div>
        {sized && (
          <div className="flex flex-col gap-1.5">
            <SelectSetting label="Size" value={size} options={sizes} disabled={running !== undefined} onChange={(next) => setSize(next as PngSize)} />
            <p className="text-xs text-muted-foreground tabular-nums">
              {pixels.width} × {pixels.height} pixels
            </p>
          </div>
        )}
        {(format === 'png' || format === 'webp') && (
          <SwitchSetting label="Transparent background" checked={transparent} disabled={running !== undefined} onChange={setTransparent} />
        )}
        {format === 'jpg' && recipe.backdrop === 'transparent' && (
          <p className="text-xs text-muted-foreground">
            JPG has no transparency, so the transparent background is filled with the look's background color.
          </p>
        )}
        {format === 'svg' && recipe.post.length > 0 && <p className="text-xs text-muted-foreground">{postNotice}</p>}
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
      <div className="-mx-4 -mb-4 flex items-center gap-3 rounded-b-xl border-t bg-muted/50 p-4">
        <p className="text-xs text-muted-foreground">A project keeps your photo, cutout, crop and look, to go on later.</p>
        <Button variant="outline" className="ml-auto" disabled={saving} onClick={() => void save()}>
          {saving ? <LoaderCircleIcon className="animate-spin" /> : <SaveIcon />}
          Save project
        </Button>
      </div>
    </>
  )
}

export function ExportDialog({ open, photo, name, onClose, ...form }: ExportDialogProps) {
  return (
    <Dialog open={open && photo !== undefined} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
        {photo && name !== undefined && <Form {...form} photo={photo} name={name} onClose={onClose} />}
      </DialogContent>
    </Dialog>
  )
}
