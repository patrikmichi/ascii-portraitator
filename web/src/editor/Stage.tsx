import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { BrushBar, type Brush } from './cutout/BrushBar'
import { BrushLayer } from './cutout/BrushLayer'
import { CompareDivider } from './CompareDivider'
import type { Frame } from './frame/crop'
import { SampleBar } from './SampleBar'
import { CropBar } from './frame/CropBar'
import { CropStage } from './frame/CropStage'
import type { Stroke } from './cutout/mask'
import { fitSize, maxSize, RecipeError, type Recipe, type Rect } from '../engine'
import { Dock, type DockProps } from './Dock'
import { DropArea, type DropProps } from './DropArea'
import type { EditorPhoto } from './photo'
import { createPreview, supportsWebGl2, type PreviewJob } from './preview'
import { compareClips, onPixels, panned, place, sharpPlace, visiblePart, zoomedAt, type Placement, type Point, type Size, type View } from './view'

const previewLimit = 1400
/** How long the view holds still before the visible part is drawn at its own resolution. */
const rest = 200
/** How long the stage holds its size before the picture is drawn anew for it. */
const quiet = 100
/** How long a rendering may take before the canvas says so. */
const patience = 200
const supported = supportsWebGl2()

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

/** The size once it has held still, at once for the first one. What is drawn anew for a size waits for this. */
function useResting(size: Size | undefined, moving: boolean): Size | undefined {
  const [held, setHeld] = useState(size)
  useEffect(() => {
    if (moving) return
    if (!held) return setHeld(size)
    const timer = setTimeout(() => setHeld(size), quiet)
    return () => clearTimeout(timer)
  }, [moving, size?.width, size?.height])
  return size && (held ?? size)
}

/**
 * The size of the stage. While a panel slides beside it, this is at once the size it will have:
 * everything is laid out for the end, and the stylesheet takes it there along with the panel.
 */
function useBox(slide: { grow: number } | undefined) {
  const [element, setElement] = useState<HTMLElement | null>(null)
  const [measured, setMeasured] = useState<Size>()
  const [seen, setSeen] = useState(slide)
  const [target, setTarget] = useState<Size>()
  const sliding = useRef(false)
  if (slide !== seen) {
    setSeen(slide)
    const from = target ?? measured
    if (slide && from) setTarget({ width: from.width + slide.grow, height: from.height })
  }
  sliding.current = target !== undefined
  useEffect(() => {
    if (!element) return
    // The sizes passed through on the way are of no interest.
    const observer = new ResizeObserver(([entry]) => sliding.current || setMeasured(entry!.contentRect))
    observer.observe(element)
    return () => observer.disconnect()
  }, [element])
  useLayoutEffect(() => {
    if (!target) return
    // None where motion is reduced, and then the stage is there already.
    const running = document
      .getAnimations()
      .filter((each) => each instanceof CSSTransition && each.transitionProperty === 'grid-template-columns')
    let current = true
    Promise.all(running.map((each) => each.finished)).then(
      () => {
        if (!current) return
        sliding.current = false
        const { width, height } = element!.getBoundingClientRect()
        setMeasured({ width, height })
        setTarget(undefined)
      },
      // Turned around midway: the run that replaced this one is waited for instead.
      () => {},
    )
    return () => {
      current = false
    }
  }, [target])
  return [setElement, target ?? measured, target !== undefined] as const
}

/** Why there is no current rendering: it failed, the style's settings cannot be drawn, or the context is gone. */
type Problem = { failure: string } | 'refused' | 'lost'

interface Props extends DropProps, DockProps {
  photo: EditorPhoto | undefined
  /** Whether the photo is the sample the editor opened with, not yet acknowledged. */
  introducing: boolean
  onDismissIntro(): void
  recipe: Recipe
  /** Why the style's settings cannot be drawn, or undefined once they can. */
  onStyleError(message: string | undefined): void
  /** The brush, while edges are refined. */
  brush: Brush | undefined
  onBrush(brush: Brush | undefined): void
  onStroke(stroke: Stroke): void
  view: View
  onView(update: (view: View) => View): void
  /** The last time a panel was set sliding beside the stage, and how much wider it makes the stage. */
  slide: { grow: number } | undefined
  /** Told the screen pixels of each picture pixel as the picture is shown. */
  onZoom(zoom: number): void
  /** What is said about the cutout. */
  status: ReactNode
  /** The first cutout is being made, and the photo is shown as it is until then. */
  waiting: boolean
  comparing: boolean
  /** The whole photo is shown, for as long as a key is held. */
  holding: boolean
  /** The crop being set on the stage. Absent outside that. */
  cropping: Frame | undefined
  /** Without a frame the whole photo is taken. */
  onCrop(frame: Frame | undefined): void
  onCropDone(): void
  onCropCancel(): void
}

export const Stage = memo(function Stage(props: Props) {
  const { photo, name, recipe, onStyleError, opening, dragging, brush, onBrush, onStroke, view, onView, onZoom, waiting, comparing, holding, cropping } = props
  const [viewport, box, sliding] = useBox(props.slide)
  const [busy, setBusy] = useState(false)
  const [slow, setSlow] = useState(false)
  const [problem, setProblem] = useState<Problem>()
  const [drawn, setDrawn] = useState<ImageData>()
  const canvas = useRef<HTMLCanvasElement>(null)
  const original = useRef<HTMLCanvasElement>(null)
  const detail = useRef<HTMLCanvasElement>(null)
  /** What the sharp part on screen was drawn from. */
  const [sharp, setSharp] = useState<PreviewJob>()
  const preview = useRef<ReturnType<typeof createPreview>>(undefined)

  useEffect(() => {
    if (!supported) return
    const created = createPreview({
      busy: setBusy,
      drawn: (image, job) => {
        const target = job.region ? detail.current : canvas.current
        if (!target) return
        if (target.width !== image.width || target.height !== image.height) {
          target.width = image.width
          target.height = image.height
        }
        target.getContext('2d')!.putImageData(image, 0, 0)
        if (job.region) return setSharp(job)
        setDrawn(job.photo.image)
        setProblem(undefined)
        onStyleError(undefined)
      },
      failed: (error) => {
        console.warn('The preview could not be drawn', error)
        if (error instanceof RecipeError && error.field === 'style.params') {
          onStyleError(`${error.message.replace(/^style\.params: the/, 'The')}.`)
          setProblem('refused')
        } else {
          setProblem({ failure: error.message })
        }
      },
      lost: () => setProblem('lost'),
    })
    preview.current = created
    return () => created.dispose()
  }, [onStyleError])

  const image = photo?.image
  const cropped = photo?.crop
  const crop = cropped ?? (image && { x: 0, y: 0, width: image.width, height: image.height })

  // At 100 percent one picture pixel, which is one of the cropped photo, is one screen pixel.
  const picture = crop && { width: crop.width / devicePixelRatio, height: crop.height / devicePixelRatio }
  // The stage has no size until it is shown, and nothing is worth drawing for it.
  const room = box?.width && box.height ? box : undefined
  const placed = picture && room && place(view, picture, room)
  // While a panel moves the canvases are only scaled.
  const resting = useResting(room, sliding)
  const fitting = picture && resting && place({ ...view, zoom: undefined }, picture, resting)
  const atRest = picture && resting && place(view, picture, resting)
  const size = fitting
    ? Math.min(previewLimit, Math.max(64, Math.round(Math.max(fitting.width, fitting.height) * devicePixelRatio)))
    : 0
  const zoom = placed?.zoom
  useEffect(() => {
    if (zoom !== undefined) onZoom(zoom)
  }, [zoom, onZoom])

  // Where the preview has fewer pixels than the screen shows, the part in sight is drawn again.
  const shownSize = placed ? Math.min(8 * maxSize, Math.round(Math.max(placed.width, placed.height) * devicePixelRatio)) : 0
  const part = placed && room && shownSize > size * 1.01 ? regionOf(placed, room, crop!, shownSize) : undefined
  const region = part && JSON.stringify(part)

  const request = useCallback(() => {
    if (!photo || !size) return
    // The settings are judged anew. A failure stays until a rendering succeeds.
    setProblem((last) => (last === 'refused' ? undefined : last))
    preview.current?.request({ photo, recipe, size })
  }, [photo, recipe, size])
  useEffect(request, [request])

  useEffect(() => {
    if (!photo || !region || sliding) return
    const timer = setTimeout(
      () => preview.current?.request({ photo, recipe, size: shownSize, region: JSON.parse(region) as Rect }),
      rest,
    )
    return () => clearTimeout(timer)
  }, [photo, recipe, shownSize, region, sliding])
  // A part drawn earlier stays while the view moves, at the place it was drawn for.
  const current = sharp && sharp.photo === photo && sharp.recipe === recipe && sharp.size === shownSize ? sharp : undefined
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
    const source = new OffscreenCanvas(image.width, image.height)
    source.getContext('2d')!.putImageData(image, 0, 0)
    const scale = width / crop.width
    target.width = width
    target.height = Math.round(crop.height * scale)
    target.getContext('2d')!.drawImage(source, -crop.x * scale, -crop.y * scale, image.width * scale, image.height * scale)
  }, [bare, compared, brush, image, crop?.x, crop?.y, crop?.width, crop?.height, width])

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

  // The brush paints on the part in sight, which keeps its canvas no larger than the stage.
  const seen = placed && room ? visiblePart(placed, room) : undefined
  const brushed = useMemo(() => {
    if (!seen || !placed || !crop) return
    const scale = crop.width / placed.width
    return { x: crop.x + seen.x * scale, y: crop.y + seen.y * scale, width: seen.width * scale, height: seen.height * scale }
  }, [crop?.x, crop?.y, crop?.width, placed?.width, seen?.x, seen?.y, seen?.width, seen?.height])

  const sides = compared && seen ? compareClips(onPixels(seen.x + split * seen.width, devicePixelRatio)) : undefined

  /** A place on the stage, given from its middle, so that it keeps up while the stage changes width. */
  const fromMiddle = <T extends { left: number; top: number }>(at: T) =>
    box && { ...at, left: `calc(50% + ${at.left - box.width / 2}px)`, top: `calc(50% + ${at.top - box.height / 2}px)` }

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

  const shown = drawn !== undefined && drawn === image
  const rendering = opening || ((slow || !shown) && !problem)
  return (
    <div className="relative flex size-full min-h-0 flex-col" data-sliding={sliding || undefined}>
      {!photo && <DropArea {...props} />}
      <div className={photo ? 'flex min-h-0 flex-1 flex-col' : 'hidden'}>
        {photo && props.introducing && <SampleBar onOpen={props.onOpen} onClose={props.onDismissIntro} />}
        <div className="relative min-h-0 flex-1 px-7 pt-7 pb-3 narrow:p-3 short:p-2.5">
          {compared && placed && seen && shown && !cropping && (
            <div className="pointer-events-none absolute inset-x-7 top-7 bottom-3 z-10 narrow:inset-3 short:inset-2.5">
              <CompareDivider
                area={fromMiddle({ left: placed.left + seen.x, top: placed.top + seen.y, width: seen.width, height: seen.height })!}
                split={split}
                onSplit={setSplit}
              />
            </div>
          )}
          {cropping && image && room && (
            <div className="absolute inset-x-7 top-7 bottom-3 z-10 bg-canvas narrow:inset-3 short:inset-2.5">
              <CropStage
                image={image}
                frame={cropping}
                box={room}
                onChange={props.onCrop}
              />
            </div>
          )}
          <div
            ref={attach}
            role="group"
            aria-label={name ? `Canvas, ${name}` : 'Canvas'}
            aria-description={movable ? 'Drag, scroll or use the arrow keys to move the view.' : undefined}
            tabIndex={movable && !cropping ? 0 : undefined}
            onKeyDown={movable ? nudge : undefined}
            onPointerDown={(event) => {
              if (brush || event.button !== 0) return
              event.currentTarget.setPointerCapture(event.pointerId)
              pointers.current.set(event.pointerId, local(event))
            }}
            onPointerMove={drag}
            onPointerUp={release}
            onPointerCancel={release}
            className={`relative size-full overflow-hidden ${movable ? 'cursor-grab touch-none active:cursor-grabbing' : 'touch-none'}`}
          >
            <div
              data-testid="picture"
              className="travels absolute bg-[repeating-conic-gradient(var(--muted)_0_25%,transparent_0_50%)] bg-size-[16px_16px]"
              style={laid && fromMiddle(laid)}
            >
              <div className="travels absolute inset-0" style={sides && { clipPath: sides.artwork }}>
                <canvas
                  ref={canvas}
                  data-testid="artwork"
                  role="img"
                  aria-label="Artwork"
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
              <canvas
                ref={original}
                data-testid="original"
                role="img"
                aria-label="Photo"
                className={`travels absolute inset-0 size-full ${bare || compared ? '' : brush ? 'opacity-35' : 'invisible'}`}
                style={sides && { clipPath: sides.photo }}
              />
              {brush && brushed && (
                <div className="absolute" style={{ left: seen!.x, top: seen!.y, width: seen!.width, height: seen!.height }}>
                  <BrushLayer brush={brush} crop={brushed} onStroke={onStroke} />
                </div>
              )}
            </div>
          </div>
        </div>
        {/* The bars fit themselves to the width of the stage, which the panels beside it take from. */}
        <div className="@container flex shrink-0 justify-center pb-4.5 narrow:pb-2.5 short:pb-2">
          {photo &&
            (cropping ? (
              <CropBar image={image!} frame={cropping} onChange={props.onCrop} onDone={props.onCropDone} onCancel={props.onCropCancel} />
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
      {photo && dragging && (
        <div className="pointer-events-none absolute inset-3 flex items-center justify-center rounded-xl border-2 border-foreground bg-background/85 text-base font-medium">
          Drop to open
        </div>
      )}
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
