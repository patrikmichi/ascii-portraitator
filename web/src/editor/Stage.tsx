import { memo, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { paint } from './bitmaps'
import { BrushBar, type Brush } from './cutout/BrushBar'
import { BrushLayer } from './cutout/BrushLayer'
import { PendingStrokes, type Released } from './cutout/PendingStrokes'
import { paintedWith } from './cutout/useBrushed'
import { CompareDivider } from './CompareDivider'
import type { Frame } from './frame/crop'
import { dragging as controlDragged, onDragsEnd } from './inspector/useDragged'
import { SampleBar } from './SampleBar'
import { CropBar } from './frame/CropBar'
import { CropStage } from './frame/CropStage'
import { Level } from './frame/Level'
import { drawPhoto, turnedSize } from './frame/turn'
import type { Stroke } from './cutout/mask'
import { fitSize, maxSize, orientation, RecipeError, type Picturable, type PostStep, type Recipe, type Rect, type Turn } from '../engine'
import { Dock, type DockProps } from './Dock'
import { DropArea, type DropProps } from './DropArea'
import type { EditorPhoto } from './photo'
import type { Clock } from './motion/clock'
import { PlayBar } from './motion/PlayBar'
import { frameAt, frameCount, moves, phaseAt, secondsOf } from './motion/recipe'
import { useHeldTime, usePlaying } from './motion/useClock'
import { whenStill } from './slide'
import { TextFrames, type TextActions } from './text/TextFrames'
import { Guides, type GuideActions } from './guides/Guides'
import { createPreview, supportsWebGl2, type PreviewJob } from './preview'
import { compareClips, drawnEnough, onPixels, panned, place, sharpPlace, visiblePart, zoomedAt, type Placement, type Point, type Drawn, type Size, type View } from './view'

const previewLimit = 1400
/** How long the view holds still before the visible part is drawn at its own resolution. */
const rest = 200
/** How long the stage holds its size before the picture is drawn anew for it. */
const quiet = 100
/** How long a rendering may take before the canvas says so. */
const patience = 200
const supported = supportsWebGl2()

/** Whether two turns differ in their angle at most. */
const sameQuarters = (one: Turn = {}, other: Turn = {}) => one.rotate === other.rotate && one.flipX === other.flipX && one.flipY === other.flipY

/** The part in sight, in the pixels of an image whose longest edge is `size`. */
function regionOf(placed: Placement, box: Size, crop: Size, size: number): Rect | undefined {
  const image = fitSize(crop, size)
  const seen = visiblePart(placed, box)
  const scale = image.width / placed.width
  const x = Math.max(0, Math.floor(seen.x * scale))
  const y = Math.max(0, Math.floor(seen.y * scale))
  const width = Math.min(maxSize, image.width - x, Math.ceil(seen.width * scale))
  const height = Math.min(maxSize, image.height - y, Math.ceil(seen.height * scale))
  return width > 0 && height > 0 ? { x, y, width, height } : undefined
}

/**
 * The size once it has held still and nothing is sliding, at once for the first one. What is drawn
 * anew for a size waits for this.
 */
function useResting(size: Size | undefined): Size | undefined {
  const [held, setHeld] = useState(size)
  useEffect(() => {
    if (!held) return setHeld(size)
    let off = () => {}
    const timer = setTimeout(() => {
      off = whenStill(() => setHeld(size))
    }, quiet)
    return () => {
      clearTimeout(timer)
      off()
    }
  }, [size?.width, size?.height])
  return size && (held ?? size)
}

function useBox() {
  const [element, setElement] = useState<HTMLElement | null>(null)
  const [box, setBox] = useState<Size>()
  useEffect(() => {
    if (!element) return
    // Drawn in the frame the size changed in, so that no frame shows the picture placed for the size before.
    const take = ({ width, height }: Size) =>
      flushSync(() => setBox((now) => (now?.width === width && now.height === height ? now : { width, height })))
    const observer = new ResizeObserver(([entry]) => take(entry!.contentRect))
    observer.observe(element)
    // Asked for before a movement starts, which needs to know where it ends.
    const relayout = () => take(element.getBoundingClientRect())
    element.addEventListener('relayout', relayout)
    return () => {
      observer.disconnect()
      element.removeEventListener('relayout', relayout)
    }
  }, [element])
  return [setElement, box] as const
}

/** Why there is no current rendering: it failed, the style's settings cannot be drawn, or the context is gone. */
type Problem = { failure: string } | 'refused' | 'lost'

/** Why the settings of a layer's style cannot be drawn. */
export interface StyleError {
  layer: number
  message: string
}

interface Props extends DropProps, DockProps, TextActions, GuideActions {
  /** The effect whose handles are over the picture. */
  guided: PostStep | undefined
  /** The text whose frame is marked. */
  chosenText: number | undefined
  /** Told the middle of what is in sight, as shares of the picture, where a new text goes. */
  onSight(x: number, y: number): void
  photo: EditorPhoto | undefined
  /** Whether the photo is the sample the editor opened with, not yet acknowledged. */
  introducing: boolean
  onDismissIntro(): void
  /** The settings of the branch that is edited, which the texts on the stage are of. */
  recipe: Recipe
  /** What is drawn: those settings, or the merged picture they go into. */
  artwork: Picturable
  /** Why there is no picture to draw, if there is none. */
  lacking?: string | undefined
  /** What the picture is drawn without. */
  note?: string | undefined
  /** The time of the motion, which plays or stands. */
  clock: Clock
  /** Why the style's settings cannot be drawn, or undefined once they can. */
  onStyleError(error: StyleError | undefined): void
  /** The brush, while edges are refined. */
  brush: Brush | undefined
  onBrush(brush: Brush | undefined): void
  onStroke(stroke: Stroke): void
  /** What is brushed over the cutout. */
  strokes: readonly Stroke[] | undefined
  /** They could not be painted, and no picture will show them. */
  unpainted: boolean
  view: View
  onView(update: (view: View) => View): void
  /** Told the screen pixels of each picture pixel as the picture is shown. */
  onZoom(zoom: number): void
  /** What is said about the cutout. */
  status: ReactNode
  /** The first cutout is being made, and the photo is shown as it is until then. */
  waiting: boolean
  comparing: boolean
  /** The whole photo is shown, for as long as a key is held. */
  holding: boolean
  /** How the photo is turned. The photo given to be drawn may lag behind while its angle is dragged. */
  turn: Turn | undefined
  /** The angle is being dragged, which a grid helps to judge. */
  angling: boolean
  /** The crop being set on the stage. Absent outside that. */
  cropping: Frame | undefined
  /** Without a frame the whole photo is taken. */
  onCrop(frame: Frame | undefined): void
  onCropDone(): void
  onCropCancel(): void
}

/** Said over what a file is dragged to. */
export function DropOverlay() {
  return (
    <div className="pointer-events-none absolute inset-3 z-20 flex items-center justify-center rounded-xl border-2 border-ring bg-background/85 text-base font-medium">
      Drop to open
    </div>
  )
}

export const Stage = memo(function Stage(props: Props) {
  const { photo, name, recipe, artwork, lacking, onStyleError, opening, dragging, brush, onBrush, onStroke, chosenText, onSight, onPick, onPlace, onCommit, onDelete, onEdit, strokes, unpainted, view, onView, onZoom, waiting, comparing, holding, cropping, turn, angling, clock, guided, onGuide, onCancel } = props
  const [viewport, box] = useBox()
  const [busy, setBusy] = useState(false)
  const [slow, setSlow] = useState(false)
  const [problem, setProblem] = useState<Problem>()
  /** The photo on the artwork, as it was given to be drawn. */
  const [drawn, setDrawn] = useState<EditorPhoto>()
  const canvas = useRef<HTMLCanvasElement>(null)
  const original = useRef<HTMLCanvasElement>(null)
  const detail = useRef<HTMLCanvasElement>(null)
  /** What the sharp part on screen was drawn from. */
  const [sharp, setSharp] = useState<PreviewJob>()
  const preview = useRef<ReturnType<typeof createPreview>>(undefined)
  /** Compared with the photo or zoomed into, the artwork is looked at pixel by pixel. */
  const exact = useRef(false)
  exact.current = comparing || view.zoom !== undefined
  const moving = lacking === undefined && moves(artwork)
  const seconds = secondsOf(artwork)
  const playing = usePlaying(clock) && moving
  const held = useHeldTime(clock)
  /** Where in its loop the picture stands; absent while it plays, and for the still picture. */
  const phase = moving && !playing && held !== undefined ? phaseAt(held, seconds) : undefined

  useEffect(() => {
    if (!supported) return
    const created = createPreview({
      busy: setBusy,
      drawn: (picture, job) => {
        const target = job.region ? detail.current : canvas.current
        if (!target) return
        paint(target, picture)
        if ('close' in picture) picture.close()
        if (job.region) return setSharp(job)
        target.dataset.phase = job.phase === undefined ? '' : String(job.phase)
        // In the frame that shows the picture, so that no tilt made for the one before lies on it.
        flushSync(() => setDrawn(job.photo))
        setProblem(undefined)
        onStyleError(undefined)
      },
      failed: (error) => {
        asked.current = undefined
        clock.pause()
        console.warn('The preview could not be drawn', error)
        // `style.params` is the bottom layer's, `layers[n].style.params` that of the one `n + 1` up.
        const at = error instanceof RecipeError ? /^(?:layers\[(\d+)\]\.)?style\.params$/.exec(error.field) : null
        if (at) {
          onStyleError({ layer: at[1] === undefined ? 0 : Number(at[1]) + 1, message: `${error.message.replace(/^.*style\.params: the/, 'The')}.` })
          setProblem('refused')
        } else {
          setProblem({ failure: error.message })
        }
      },
      lost: () => {
        asked.current = undefined
        clock.pause()
        setProblem('lost')
      },
      mayShrink: () => (controlDragged() || clock.playing()) && !exact.current,
    })
    preview.current = created
    const off = onDragsEnd(created.settle)
    return () => {
      off()
      asked.current = undefined
      created.dispose()
    }
  }, [onStyleError, clock])

  const image = photo?.image
  const cropped = photo?.crop
  const drawnTurn = photo?.turn
  const upright = image && turnedSize(image, drawnTurn)
  const crop = cropped ?? (upright && { x: 0, y: 0, ...upright })

  // At 100 percent one picture pixel, which is one of the cropped photo, is one screen pixel.
  const picture = crop && { width: crop.width / devicePixelRatio, height: crop.height / devicePixelRatio }
  // The stage has no size until it is shown, and nothing is worth drawing for it.
  const room = box?.width && box.height ? box : undefined
  const placed = picture && room && place(view, picture, room)
  // While a panel moves the canvases are only scaled.
  /** What the whole picture was last asked in, which serves every smaller size too. */
  const asked = useRef<Drawn>(undefined)
  const resting = useResting(room)
  const fitting = picture && resting && place({ ...view, zoom: undefined }, picture, resting)
  const atRest = picture && resting && place(view, picture, resting)
  const resizing = room !== undefined && (room.width !== resting!.width || room.height !== resting!.height)
  const size = fitting
    ? Math.min(previewLimit, Math.max(64, Math.round(Math.max(fitting.width, fitting.height) * devicePixelRatio)))
    : 0
  const zoom = placed?.zoom
  // Told once nothing slides, so that the editor is not drawn anew on the way.
  useEffect(() => {
    if (zoom !== undefined) return whenStill(() => onZoom(zoom))
  }, [zoom, onZoom])

  // Where the preview has fewer pixels than the screen shows, the part in sight is drawn again.
  const shownSize = placed ? Math.min(8 * maxSize, Math.round(Math.max(placed.width, placed.height) * devicePixelRatio)) : 0
  const part = placed && room && shownSize > size * 1.01 ? regionOf(placed, room, crop!, shownSize) : undefined
  const region = part && JSON.stringify(part)

  // The crop overlay hides the artwork, which is drawn once for the crop that is kept.
  const covered = cropping !== undefined || lacking !== undefined
  const request = useCallback(() => {
    if (!photo || !size || covered || playing) return
    // The settings are judged anew. A failure stays until a rendering succeeds.
    setProblem((last) => (last === 'refused' ? undefined : last))
    const job = { photo, recipe: artwork, size, phase }
    if (drawnEnough(asked.current, job)) return
    asked.current = job
    preview.current?.request(job)
  }, [photo, artwork, size, covered, playing, phase])
  useEffect(request, [request])

  // While it plays, the frame that belongs to this moment is asked for. One that is not drawn in
  // time is passed over, which keeps the speed.
  useEffect(() => {
    if (!playing || !photo || !size || covered) return
    setProblem((last) => (last === 'refused' ? undefined : last))
    asked.current = undefined
    let tick: number
    let last: number | undefined
    const next = () => {
      const index = frameAt(clock.time()!, seconds)
      if (index !== last) {
        last = index
        preview.current?.request({ photo, recipe: artwork, size, phase: index / frameCount(seconds), playing: true })
      }
      tick = requestAnimationFrame(next)
    }
    next()
    return () => cancelAnimationFrame(tick)
  }, [playing, photo, artwork, size, covered, seconds, clock])

  useEffect(() => {
    if (!photo || !region || covered || playing) return
    let off = () => {}
    const timer = setTimeout(() => {
      off = whenStill(() => preview.current?.request({ photo, recipe: artwork, size: shownSize, region: JSON.parse(region) as Rect, phase }))
    }, rest)
    return () => {
      clearTimeout(timer)
      off()
    }
  }, [photo, artwork, shownSize, region, covered, playing, phase])
  // A part drawn earlier stays while the view moves, at the place it was drawn for.
  // While the stage changes size the part keeps its place by its share of the picture.
  const current =
    !playing && sharp && sharp.photo === photo && sharp.recipe === artwork && sharp.phase === phase && (sharp.size === shownSize || resizing) && part
      ? sharp
      : undefined
  // Laid on whole screen pixels, so that the sharp part and the hole under it meet exactly.
  const laid = placed && {
    left: onPixels(placed.left, devicePixelRatio),
    top: onPixels(placed.top, devicePixelRatio),
    width: onPixels(placed.width, devicePixelRatio),
    height: onPixels(placed.height, devicePixelRatio),
  }
  const sharpened = current && laid && sharpPlace(current.region!, fitSize(crop!, current.size), laid, devicePixelRatio)

  useEffect(() => {
    if (!busy) return setSlow(false)
    const timer = setTimeout(() => setSlow(true), patience)
    return () => clearTimeout(timer)
  }, [busy])

  const bare = holding || waiting
  const [split, setSplit] = useState(0.5)
  const compared = comparing && !bare

  // The photo under the artwork: shown in its place, and faintly while edges are refined.
  const width = atRest ? Math.min(Math.round(atRest.width * devicePixelRatio), Math.round(crop!.width)) : 0
  useEffect(() => {
    const target = original.current
    if (!(bare || brush || compared) || !target || !image || !crop || !width) return
    drawPhoto(target, image, crop, drawnTurn, width)
  }, [bare, compared, brush, image, drawnTurn, crop?.x, crop?.y, crop?.width, crop?.height, width])

  // Until a new angle is drawn, and while it is dragged, what was drawn at another is tilted to it,
  // about the turned picture's middle.
  const tiltFrom = (from: Turn | undefined) =>
    image && crop && upright && turn !== from ? {
      transformOrigin: `${((upright.width / 2 - crop.x) / crop.width) * 100}% ${((upright.height / 2 - crop.y) / crop.height) * 100}%`,
      transform: `rotate(${(turn?.straighten ?? 0) - (from?.straighten ?? 0)}deg) scale(${orientation(image, turn).scale / orientation(image, from).scale})`,
    } : undefined
  // The artwork on screen can be older than the angle: it was drawn at another, of the same crop and
  // quarter turns.
  const behind = drawn && drawn.image === image && drawn.crop === cropped && sameQuarters(drawn.turn, turn)
  const tilt = tiltFrom(behind ? drawn.turn : drawnTurn)
  const tiltPhoto = tiltFrom(drawnTurn)

  const movable = placed?.movable === true && !brush
  const stage = useRef<HTMLDivElement | null>(null)
  const attach = useCallback(
    (element: HTMLDivElement | null) => {
      stage.current = element
      viewport(element)
    },
    [viewport],
  )
  /** A place in the window, in the stage's own pixels. */
  const local = ({ clientX, clientY }: { clientX: number; clientY: number }): Point => {
    const bounds = stage.current!.getBoundingClientRect()
    return { x: clientX - bounds.left, y: clientY - bounds.top }
  }
  const latest = useRef({ picture, room })
  latest.current = { picture, room }
  const pointers = useRef(new Map<number, Point>())

  const zoomBy = (factor: number, point: Point) => {
    const { picture, room } = latest.current
    if (!picture || !room) return
    onView((now) => zoomedAt(now, place(now, picture, room).zoom * factor, point, picture, room))
  }
  const panBy = (dx: number, dy: number) => {
    const { picture, room } = latest.current
    if (picture && room) onView((now) => panned(now, dx, dy, picture, room))
  }

  // Listened to by hand: React cannot keep the browser from zooming the page instead.
  useEffect(() => {
    const element = stage.current
    if (!element) return
    const wheel = (event: WheelEvent) => {
      event.preventDefault()
      if (event.ctrlKey || event.metaKey) zoomBy(Math.exp(-Math.max(-50, Math.min(50, event.deltaY)) / 100), local(event))
      else panBy(-event.deltaX, -event.deltaY)
    }
    element.addEventListener('wheel', wheel, { passive: false })
    return () => element.removeEventListener('wheel', wheel)
  }, [photo !== undefined])

  const drag = (event: PointerEvent) => {
    const last = pointers.current.get(event.pointerId)
    if (!last) return
    const at = local(event)
    const other = [...pointers.current].find(([id]) => id !== event.pointerId)?.[1]
    pointers.current.set(event.pointerId, at)
    if (!other) return panBy(at.x - last.x, at.y - last.y)
    const apart = (from: Point) => Math.hypot(from.x - other.x, from.y - other.y)
    zoomBy(apart(at) / Math.max(1, apart(last)), { x: (at.x + other.x) / 2, y: (at.y + other.y) / 2 })
  }
  const release = (event: PointerEvent) => void pointers.current.delete(event.pointerId)
  const nudge = (event: KeyboardEvent) => {
    const [dx, dy] = { ArrowLeft: [1, 0], ArrowRight: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[event.key] ?? []
    if (dx === undefined || !movable) return
    event.preventDefault()
    panBy(dx * 40, dy! * 40)
  }
  /** Pans to a handle or a text that Tab has reached outside the view. */
  const reveal = ({ key, target, currentTarget }: KeyboardEvent) => {
    if (key !== 'Tab' || target === currentTarget) return
    const box = currentTarget.getBoundingClientRect()
    const at = (target as Element).getBoundingClientRect()
    const into = (start: number, end: number, from: number, to: number) => (start < from ? from - start : end > to ? to - end : 0)
    panBy(into(at.left, at.right, box.left, box.right), into(at.top, at.bottom, box.top, box.bottom))
  }

  // The brush paints on the part in sight, which keeps its canvas no larger than the stage.
  const seen = placed && room ? visiblePart(placed, room) : undefined
  const brushed = useMemo(() => {
    if (!seen || !placed || !crop) return
    const scale = crop.width / placed.width
    return { x: crop.x + seen.x * scale, y: crop.y + seen.y * scale, width: seen.width * scale, height: seen.height * scale }
  }, [crop?.x, crop?.y, crop?.width, placed?.width, seen?.x, seen?.y, seen?.width, seen?.height])

  // A released stroke stays on screen until the artwork drawn with it is there, or it is taken back.
  const [released, setReleased] = useState<readonly Released[]>([])
  const onArtwork = drawn?.mask && paintedWith.get(drawn.mask)
  const pending = released.filter(
    (each) => !unpainted && each.image === image && each.turn === drawnTurn && strokes?.includes(each.stroke) && !onArtwork?.includes(each.stroke),
  )
  if (pending.length !== released.length) setReleased(pending)
  const keep = useCallback(
    (stroke: Stroke, shape: Pick<Released, 'points' | 'radius'>) => {
      setReleased((now) => [...now, { stroke, image: image!, turn: drawnTurn, ...shape }])
      onStroke(stroke)
    },
    [image, drawnTurn, onStroke],
  )

  const sight = seen && placed ? [(seen.x + seen.width / 2) / placed.width, (seen.y + seen.height / 2) / placed.height] : undefined
  useEffect(() => {
    if (sight) onSight(sight[0]!, sight[1]!)
  }, [sight?.[0], sight?.[1], onSight])
  /** Where the pointer went down on the picture's surroundings: a press that does not move lets the text go. */
  const pressed = useRef<Point>(undefined)

  const sides = compared && seen ? compareClips(onPixels(seen.x + split * seen.width, devicePixelRatio)) : undefined

  if (!supported) {
    return (
      <div className="flex size-full items-center justify-center p-6">
        <p role="alert" className="max-w-sm text-center">
          This browser can't draw the preview. Turn on hardware acceleration or use a current version of Chrome, Edge,
          Firefox or Safari.
        </p>
      </div>
    )
  }

  const shown = drawn !== undefined && drawn.image === image
  const rendering = opening || ((slow || !shown) && !problem)
  return (
    <div className="relative flex size-full min-h-0 flex-col">
      {!photo && <DropArea {...props} />}
      <div className={photo ? 'flex min-h-0 flex-1 flex-col' : 'hidden'}>
        {photo && props.introducing && <SampleBar onOpen={props.onOpen} onClose={props.onDismissIntro} />}
        <div className="relative min-h-0 flex-1 px-7 pt-7 pb-3 narrow:p-3 short:p-2.5">
          {lacking !== undefined && !cropping && (
            <div role="status" className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-1 bg-canvas p-6 text-center">
              <p className="text-sm font-medium">Nothing to draw yet</p>
              <p className="max-w-sm text-sm text-muted-foreground">{lacking}</p>
            </div>
          )}
          {props.note && !lacking && !cropping && (
            <p role="status" className="absolute inset-x-3 bottom-3 z-10 mx-auto w-fit rounded-md border bg-background px-3 py-1.5 text-xs">
              {props.note}
            </p>
          )}
          {compared && placed && seen && shown && !cropping && (
            <div className="pointer-events-none absolute inset-x-7 top-7 bottom-3 z-10 narrow:inset-3 short:inset-2.5">
              <CompareDivider
                area={{ left: placed.left + seen.x, top: placed.top + seen.y, width: seen.width, height: seen.height }}
                split={split}
                onSplit={setSplit}
              />
            </div>
          )}
          {cropping && image && room && (
            <div className="absolute inset-x-7 top-7 bottom-3 z-10 bg-canvas narrow:inset-3 short:inset-2.5">
              <CropStage
                image={image}
                turn={turn}
                angling={angling}
                frame={cropping}
                box={room}
                onChange={props.onCrop}
              />
            </div>
          )}
          <div
            ref={attach}
            data-relayout
            data-unclip
            role="group"
            aria-label={name ? `Canvas, ${name}` : 'Canvas'}
            aria-description={movable ? 'Drag, scroll or use the arrow keys to move the view.' : undefined}
            tabIndex={movable && !cropping ? 0 : undefined}
            onKeyDown={movable ? nudge : undefined}
            onKeyUp={reveal}
            onPointerDown={(event) => {
              if (brush || event.button !== 0) return
              pressed.current = local(event)
              event.currentTarget.setPointerCapture(event.pointerId)
              pointers.current.set(event.pointerId, local(event))
            }}
            onPointerMove={drag}
            onPointerUp={(event) => {
              release(event)
              const from = pressed.current
              pressed.current = undefined
              const at = from && local(event)
              if (at && Math.hypot(at.x - from.x, at.y - from.y) < 4) onPick(undefined)
            }}
            onPointerCancel={release}
            // Focus would scroll a box that only hides what is past its edges, and the view is panned instead.
            className={`relative size-full overflow-clip ${movable ? 'cursor-grab touch-none active:cursor-grabbing' : 'touch-none'}`}
          >
            <div
              data-testid="picture"
              data-slide="move"
              // The crop has the photo itself to show, and the artwork would lie behind it.
              className={`absolute bg-[repeating-conic-gradient(var(--muted)_0_25%,transparent_0_50%)] bg-size-[16px_16px] ${covered ? 'invisible' : ''} ${tilt || tiltPhoto ? 'overflow-clip' : ''}`}
              style={laid}
            >
              <div className="absolute inset-0" style={tilt}>
                <div className="absolute inset-0" style={sides && { clipPath: sides.artwork }}>
                  <canvas
                    ref={canvas}
                    data-testid="artwork"
                    role="img"
                    aria-label="Artwork"
                    aria-busy={busy}
                    className={`size-full ${shown && !bare ? '' : 'invisible'}`}
                    style={sharpened && !bare ? { clipPath: sharpened.hole } : undefined}
                  />
                  <canvas
                    ref={detail}
                    data-testid="sharp"
                    aria-hidden="true"
                    className={`absolute ${current && !bare ? '' : 'invisible'}`}
                    style={sharpened?.style}
                  />
                </div>
              </div>
              <div className="absolute inset-0" style={tiltPhoto}>
                <canvas
                  ref={original}
                  data-testid="original"
                  role="img"
                  aria-label="Photo"
                  className={`absolute inset-0 size-full ${bare || compared ? '' : brush ? 'opacity-35' : 'invisible'}`}
                  style={sides && { clipPath: sides.photo }}
                />
              </div>
              {angling && <Level />}
              {recipe.texts && crop && !cropping && !brush && !compared && !bare && (
                <TextFrames
                  texts={recipe.texts}
                  chosen={chosenText}
                  picture={crop}
                  onPick={onPick}
                  onPlace={onPlace}
                  onCommit={onCommit}
                  onDelete={onDelete}
                  onEdit={onEdit}
                />
              )}
              {guided && laid && crop && !cropping && !brush && !compared && !bare && (
                <Guides key={guided.id} step={guided} size={laid} onGuide={onGuide} onCommit={onCommit} onCancel={onCancel} />
              )}
              {pending.length > 0 && <PendingStrokes released={pending} crop={crop!} />}
              {brush && brushed && (
                <div className="absolute" style={{ left: seen!.x, top: seen!.y, width: seen!.width, height: seen!.height }}>
                  <BrushLayer brush={brush} crop={brushed} image={image!} turn={drawnTurn} onStroke={keep} />
                </div>
              )}
            </div>
          </div>
        </div>
        {photo && moving && !cropping && !brush && (
          <div className="flex shrink-0 justify-center px-4 pb-2">
            <PlayBar clock={clock} seconds={seconds} />
          </div>
        )}
        {/* The bars fit themselves to the width of the stage, which the panels beside it take from. */}
        <div className="@container flex shrink-0 justify-center pb-4.5 narrow:pb-2.5 short:pb-2">
          {photo &&
            (cropping ? (
              <CropBar image={turnedSize(image!, turn)} frame={cropping} onChange={props.onCrop} onDone={props.onCropDone} onCancel={props.onCropCancel} />
            ) : brush ? (
              <BrushBar brush={brush} onChange={onBrush} onDone={() => onBrush(undefined)} />
            ) : (
              <Dock {...props} />
            ))}
        </div>
      </div>
      {photo && holding && (
        <p className="pointer-events-none absolute bottom-24 left-1/2 z-10 -translate-x-1/2 rounded-full bg-black/75 px-3 py-1 text-xs whitespace-nowrap text-white">
          Original photo
        </p>
      )}
      {photo && props.status}
      {photo && rendering && !bare && (
        <p aria-hidden="true" data-testid="status" className="absolute bottom-24 left-1/2 -translate-x-1/2 rounded-full border bg-background px-3 py-1 text-xs shadow-sm">
          {opening ? 'Opening photo…' : 'Rendering…'}
        </p>
      )}
      {photo && dragging && <DropOverlay />}
      {photo && problem === 'refused' && !shown && !opening && (
        <Alert variant="destructive" className="absolute inset-x-3 bottom-20 mx-auto w-auto max-w-md shadow-lg">
          <AlertTitle>The preview could not be drawn.</AlertTitle>
          <AlertDescription>Check the style settings.</AlertDescription>
        </Alert>
      )}
      {photo && problem && problem !== 'refused' && (
        <Alert variant="destructive" className="absolute inset-x-3 bottom-20 mx-auto w-auto max-w-md shadow-lg">
          <AlertTitle>The preview could not be drawn.</AlertTitle>
          <AlertDescription className="flex flex-col items-start gap-2">
            {problem !== 'lost' && problem.failure}
            <Button
              variant="outline"
              className="text-foreground"
              onClick={() => {
                setProblem(undefined)
                if (problem !== 'lost') return request()
                preview.current?.reset()
              }}
            >
              {problem === 'lost' ? 'Reload preview' : 'Try again'}
            </Button>
          </AlertDescription>
        </Alert>
      )}
    </div>
  )
})
