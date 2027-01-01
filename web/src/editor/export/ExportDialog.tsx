import { parseRecipe, stylesIn } from '../../effects'
import { ClipboardCopyIcon, DownloadIcon, LoaderCircleIcon } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Progress } from '@/components/ui/progress'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { isGraph, isMerged, layersOf, looksIn, type Picturable, type Photo } from '../../engine'
import { exportSize, graphVectorNotice, isTextStyle, mergedTextNotice, postNotice, textLayer, textSide, seeThrough, uncutNotices, writesType, type PngSize } from '../../export'
import { SelectSetting } from '../inspector/SelectSetting'
import { SwitchSetting } from '../inspector/SwitchSetting'
import { shortName, styleById } from '../catalog'
import { stackOf, titles } from '../layers/stack'
import { moves } from '../motion/recipe'
import { checkSupport, type Format as AnimationFormat } from '../../motion/encode'
import { animate, pixelsOf } from './animate'
import { copiesPictures, copyBlob, download } from './files'
import { animationOf, animations, fileName, formats, isPicture, unavailable, writtenLook, type Format } from './formats'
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
  recipe: Picturable
  /** Every output's picture, where all of them can be exported at once. */
  branches?: readonly Picturable[] | undefined
  /** Where in its loop a recipe's picture stands on screen; absent for the still one. */
  phaseOf(recipe: Picturable): number | undefined
  onClose(): void
  announce(message: string): void
}

const sizes = [
  { value: '2k', label: '2K' },
  { value: '4k', label: '4K' },
  { value: 'original', label: 'Original' },
]

type FormProps = Omit<ExportDialogProps, 'open' | 'photo' | 'name' | 'opening'> & { photo: Photo; name: string }

/** Why each animated format cannot be written at these pixels, as the browser says; unknown until it has. */
function useSupport(wanted: boolean, photo: Photo) {
  const [support, setSupport] = useState<Partial<Record<string, string | null>>>({})
  const { image, crop, turn } = photo
  useEffect(() => {
    if (!wanted) return
    let gone = false
    for (const { value, edges, rates } of animations) {
      for (const edge of edges) {
        void checkSupport(value, { ...pixelsOf({ image, crop, turn }, edge), fps: rates[0]! })
          .then((found) => (found.supported ? null : found.reason))
          .catch(() => 'The encoder could not be loaded.')
          .then((reason) => !gone && setSupport((now) => ({ ...now, [`${value} ${edge}`]: reason })))
      }
    }
    return () => void (gone = true)
  }, [wanted, image, crop, turn])
  return (format: AnimationFormat, edge: number) => support[`${format} ${edge}`]
}

/** A video has even sides: it loses an odd last row or column. */
const fileSize = (format: AnimationFormat, { width, height }: { width: number; height: number }) =>
  format === 'gif' ? { width, height } : { width: width - (width % 2), height: height - (height % 2) }

interface Made {
  done: number
  count: number
  /** When the first frame was asked for, in ms. */
  since: number
}

/** How far an animation is, and how long it still takes. */
function Making({ done, count, since }: Made) {
  const left = done ? Math.ceil(((performance.now() - since) / done) * (count - done) / 1000) : undefined
  return (
    <div className="flex flex-col gap-1.5">
      <Progress label="Export" value={(done / count) * 100} />
      <p className="text-xs text-muted-foreground tabular-nums">
        Frame {done} of {count}
        {left !== undefined && left > 0 && `, about ${left} s left`}
      </p>
    </div>
  )
}

function Form({ photo, pending, cutting, name, recipe, branches, phaseOf, announce, onClose }: FormProps) {
  const moving = moves(recipe)
  const [wanted, setFormat] = useState<Format>(moving ? 'mp4' : 'png')
  const [edgeChoice, setEdge] = useState<number>()
  const [rateChoice, setRate] = useState<number>()
  const [made, setMade] = useState<Made>()
  const [size, setSize] = useState<PngSize>('4k')
  /** Chosen with the switch; until then each look keeps its own background. */
  const [choice, setTransparent] = useState<boolean>()
  // The sides of a merged picture keep the backdrops they were merged with.
  const transparentOf = (each: Picturable) => !isMerged(each) && !isGraph(each) && (choice ?? each.backdrop === 'transparent')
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
  /** With merges, what comes out of the graph is no longer one for each branch. */
  const noun = [recipe, ...(branches ?? [])].some(isMerged) ? 'Output' : 'Branch'
  const supportOf = useSupport(moving, photo)
  const edgeOf = (format: AnimationFormat) => {
    const { edges } = animationOf(format)!
    return edges.find((each) => each === edgeChoice) ?? edges[0]!
  }
  const still = chosenRecipes.findIndex((each) => !moves(each))
  const refused = (format: Format) => {
    const animated = animationOf(format)
    if (!animated) return chosenRecipes.map((each) => unavailable(format, each, awaited)).find((reason) => reason !== undefined)
    if (still >= 0) return all && several ? `${noun} ${still + 1} does not move.` : 'This picture does not move.'
    return supportOf(animated.value, edgeOf(animated.value)) ?? undefined
  }
  // A format that is refused gives way to the next one of its kind.
  const fallback: Format = moving ? (animations.find(({ value }) => !refused(value))?.value ?? 'png') : 'png'
  const format = refused(wanted) ? fallback : wanted
  const animated = animationOf(format)
  const rate = animated && (animated.rates.find((each) => each === rateChoice) ?? animated.rates[0]!)
  /** The browser has not yet said whether it can write the file. */
  const asking = animated !== undefined && supportOf(animated.value, edgeOf(animated.value)) === undefined
  const unwritable = moving ? [...new Set(animations.flatMap(({ value }) => refused(value) ?? []))] : []
  const reason = refused('text') ?? refused('svg')
  const sides = stylesIn(recipe)
  const merged = isMerged(recipe)
  // The layers a text can be made of, one of which it holds.
  const side = (merged && textSide(recipe, awaited)) || (isGraph(recipe) && writtenLook('text', recipe, awaited)) || sides[0] || parseRecipe({ version: 1, style: { id: 'ascii' } })
  const layers = layersOf(side, awaited)
  const textual = layers.filter(({ omitted, layer }) => !omitted && isTextStyle(layer.style.id, layer.style.params))
  const [picked, setLayer] = useState<number>()
  const written = format === 'text' ? textLayer(layers, textual.some(({ index }) => index === picked) ? picked : undefined) : undefined
  const names = titles(stackOf(side))
  const clearable = !merged && !isGraph(recipe) && (format === 'png' || format === 'webp' || format === 'svg' || format === 'gif')
  const settings: Settings = { format, size, transparent: clearable && transparent, layer: written?.index }
  const pixels = animated ? fileSize(animated.value, pixelsOf(photo, edgeOf(animated.value))) : exportSize(size, photo)
  /** Why what moves on screen is not all in this file. */
  const unmoved =
    !moving || phaseOf(recipe) === undefined
      ? undefined
      : format === 'grid'
        ? 'The style grid shows still pictures.'
        : // Of all that moves, text has the characters that come and go.
          format === 'text' && moves({ ...side, motion: side.motion && { ...side.motion, effects: side.motion.effects.filter(({ id }) => id !== 'reveal') } })
          ? 'Text holds characters alone, so motion of light and of effects stays still in it.'
          : undefined
  const whole = chosenRecipes.length > 1
  const styleOf = (each: Picturable) => (isMerged(each) ? 'merged' : isGraph(each) ? 'canvas' : each.style.id)
  const file = fileName(name, format === 'text' && written ? written.layer.style.id : styleOf(recipe), format)
  /** Where a note is about one of several outputs, it names which. */
  const of = (index: number) => (whole ? `${noun} ${index + 1}: ` : '')
  /** What the merged pictures lose in this format: the sides an SVG leaves out, and masks without a cutout. */
  const lost = chosenRecipes.flatMap((each, index) => {
    if (!isMerged(each)) return []
    const left =
      format === 'svg'
        ? looksIn(each).flatMap((look, i) =>
            unavailable('svg', look, awaited) ? [`Side ${i + 1} (${styleById(look.style.id).label}) has no SVG form and is left out.`] : [],
          )
        : []
    return [...left, ...(awaited.mask ? [] : uncutNotices(each))].map((note) => `${of(index)}${note}`)
  })
  const fill = chosenRecipes.some(isMerged) ? "the first side's background color" : "the look's background color"
  const sized = isPicture(format) || format === 'svg'
  // The clipboard holds one thing.
  const copy = whole ? undefined : format === 'text' ? 'Copy text' : isPicture(format) && copiesPictures() ? 'Copy picture' : undefined

  const run = async (action: 'download' | 'copy') => {
    const { signal } = (work.current = new AbortController())
    setRunning(action)
    setProblem('')
    /** One file of one recipe. */
    const make = async (latest: Photo, each: Picturable, part: Settings) => {
      if (!animated) return produce(latest, each, { ...part, phase: phaseOf(each) }, signal)
      const since = performance.now()
      setMade({ done: 0, count: 1, since })
      const video = { format: animated.value, edge: edgeOf(animated.value), fps: rate!, transparent: clearable && transparentOf(each) }
      return animate(latest, each, video, signal, (done, count) => setMade({ done, count, since }))
    }
    try {
      if (action === 'copy') {
        // Not awaited: the clipboard takes what is to come only in the turn of the click.
        const blob = settled(signal).then((latest) => produce(latest, recipe, { ...settings, phase: phaseOf(recipe) }, signal, true))
        await copyBlob(format === 'text' ? 'text/plain' : 'image/png', blob)
      } else if (whole) {
        const latest = await settled(signal)
        for (const [index, each] of chosenRecipes.entries()) {
          // Each branch has layers of its own, of which a text holds the topmost.
          const blob = await make(latest, each, { ...settings, transparent: clearable && transparentOf(each), layer: undefined })
          download(blob, fileName(name, styleOf(each), format, index + 1))
        }
      } else {
        download(await make(await settled(signal), recipe, settings), file)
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
      if (!signal.aborted) {
        setRunning(undefined)
        setMade(undefined)
      }
    }
  }

  const cancel = () => {
    work.current?.abort()
    setRunning(undefined)
    setMade(undefined)
  }

  const icon = (action: 'download' | 'copy') =>
    running === action ? <LoaderCircleIcon className="animate-spin" /> : action === 'copy' ? <ClipboardCopyIcon /> : <DownloadIcon />

  return (
    <>
      <DialogHeader>
        <DialogTitle>Export</DialogTitle>
        <DialogDescription className="truncate" title={whole ? undefined : file}>
          {whole ? `${chosenRecipes.length} files, one for each ${noun.toLowerCase()}` : shortName(file, 44)}
        </DialogDescription>
      </DialogHeader>
      <div className="flex flex-col gap-4">
        {several && (
          <ToggleGroup
            aria-label={noun === 'Output' ? 'Outputs' : 'Branches'}
            className="grid w-full grid-cols-2"
            spacing={1.5}
            variant="outline"
            disabled={running !== undefined}
            value={[all ? 'all' : 'this']}
            onValueChange={(next) => next[0] && setAll(next[0] === 'all')}
          >
            {[
              { value: 'this', label: `This ${noun.toLowerCase()}` },
              { value: 'all', label: noun === 'Output' ? 'All outputs' : 'All branches' },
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
            {[...(moving ? animations : []), ...formats]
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
          {unwritable.map((each) => (
            <p key={each} className="text-xs text-muted-foreground">
              {each}
            </p>
          ))}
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
        {animated && (
          <div className="flex flex-col gap-1.5">
            <SelectSetting
              label="Size"
              value={String(edgeOf(animated.value))}
              options={animated.edges.map((each) => ({ value: String(each), label: `${each} px` }))}
              disabled={running !== undefined}
              onChange={(next) => setEdge(Number(next))}
            />
            <p className="text-xs text-muted-foreground tabular-nums">
              {pixels.width} × {pixels.height} pixels
            </p>
            <SelectSetting
              label="Frames a second"
              value={String(rate)}
              options={[...animated.rates].sort((a, b) => a - b).map((each) => ({ value: String(each), label: String(each) }))}
              disabled={running !== undefined}
              onChange={(next) => setRate(Number(next))}
            />
          </div>
        )}
        {(format === 'mp4' || format === 'webm') && chosenRecipes.some(seeThrough) && (
          <p className="text-xs text-muted-foreground">
            MP4 and WebM have no transparency, so the transparent background is filled with {fill}.
          </p>
        )}
        {clearable && (
          <SwitchSetting label="Transparent background" checked={transparent} disabled={running !== undefined} onChange={setTransparent} />
        )}
        {format === 'jpg' && chosenRecipes.some(seeThrough) && (
          <p className="text-xs text-muted-foreground">
            JPG has no transparency, so the transparent background is filled with {fill}.
          </p>
        )}
        {format === 'svg' && chosenRecipes.some((each) => isMerged(each) || (!isGraph(each) && each.post.length > 0)) && <p className="text-xs text-muted-foreground">{postNotice}</p>}
        {lost.map((note) => (
          <p key={note} className="text-xs text-muted-foreground">
            {note}
          </p>
        ))}
        {format === 'text' && chosenRecipes.some(isMerged) && <p className="text-xs text-muted-foreground">{mergedTextNotice}</p>}
        {(format === 'svg' || format === 'text') && chosenRecipes.some(isGraph) && <p className="text-xs text-muted-foreground">{graphVectorNotice}</p>}
        {format === 'grid' && (
          <p className="text-xs text-muted-foreground">One PNG with this photo in six styles, in the colors of the look.</p>
        )}
        {unmoved && <p className="text-xs text-muted-foreground">{unmoved}</p>}
        {made && <Making {...made} />}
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
        <Button disabled={running !== undefined || asking} onClick={() => void run('download')}>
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
