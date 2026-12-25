import { MinusIcon, PlusIcon, SplitSquareHorizontalIcon } from 'lucide-react'
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { RecipeError, type Recipe } from '../engine'
import { DropArea, type DropProps } from './DropArea'
import { IconButton } from './IconButton'
import type { EditorPhoto } from './photo'
import { createPreview, supportsWebGl2 } from './preview'

const previewLimit = 1400
const zooms = [1, 1.5, 2, 3, 4]
/** How long a rendering may take before the canvas says so. */
const patience = 200
const supported = supportsWebGl2()

interface Size {
  width: number
  height: number
}

function useBox() {
  const [element, setElement] = useState<HTMLElement | null>(null)
  const [box, setBox] = useState<Size>()
  useEffect(() => {
    if (!element) return
    const observer = new ResizeObserver(([entry]) => setBox(entry!.contentRect))
    observer.observe(element)
    return () => observer.disconnect()
  }, [element])
  return [setElement, box] as const
}

const holds = (event: KeyboardEvent) => event.key === ' ' || event.key === 'Enter'

/** Why there is no current rendering: it failed, the style's settings cannot be drawn, or the context is gone. */
type Problem = { failure: string } | 'refused' | 'lost'

interface Props extends DropProps {
  photo: EditorPhoto | undefined
  name: string | undefined
  recipe: Recipe
  /** Why the style's settings cannot be drawn, or undefined once they can. */
  onStyleError(message: string | undefined): void
}

export const Stage = memo(function Stage({ photo, name, recipe, onStyleError, ...drop }: Props) {
  const { opening, dragging } = drop
  const [viewport, box] = useBox()
  const [zoom, setZoom] = useState(1)
  const [comparing, setComparing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [slow, setSlow] = useState(false)
  const [problem, setProblem] = useState<Problem>()
  const [drawn, setDrawn] = useState<ImageData>()
  const canvas = useRef<HTMLCanvasElement>(null)
  const original = useRef<HTMLCanvasElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const preview = useRef<ReturnType<typeof createPreview>>(undefined)
  const pan = useRef<{ x: number; y: number; left: number; top: number }>(undefined)

  useEffect(() => {
    if (!supported) return
    const created = createPreview({
      busy: setBusy,
      drawn: (image, job) => {
        const target = canvas.current
        if (!target) return
        if (target.width !== image.width || target.height !== image.height) {
          target.width = image.width
          target.height = image.height
        }
        target.getContext('2d')!.putImageData(image, 0, 0)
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
  useEffect(() => setZoom(1), [image])

  // A change of zoom keeps the middle of the artwork in view.
  useLayoutEffect(() => {
    const { current } = scroller
    if (!current) return
    current.scrollLeft = (current.scrollWidth - current.clientWidth) / 2
    current.scrollTop = (current.scrollHeight - current.clientHeight) / 2
  }, [zoom])

  let fit: Size | undefined
  // The stage has no size until it is shown, and nothing is worth drawing for it.
  if (image && box?.width && box.height) {
    const scale = Math.min(box.width / image.width, box.height / image.height)
    fit = { width: Math.floor(image.width * scale), height: Math.floor(image.height * scale) }
  }
  const size = fit
    ? Math.min(previewLimit, Math.max(64, Math.round(Math.max(fit.width, fit.height) * zoom * devicePixelRatio)))
    : 0

  const request = useCallback(() => {
    if (!photo || !size) return
    // The settings are judged anew. A failure stays until a rendering succeeds.
    setProblem((last) => (last === 'refused' ? undefined : last))
    preview.current?.request({ photo, recipe, size })
  }, [photo, recipe, size])
  useEffect(request, [request])

  useEffect(() => {
    if (!busy) return setSlow(false)
    const timer = setTimeout(() => setSlow(true), patience)
    return () => clearTimeout(timer)
  }, [busy])

  const compare = (on: boolean) => {
    const target = original.current
    if (on && target && image && canvas.current) {
      const source = new OffscreenCanvas(image.width, image.height)
      source.getContext('2d')!.putImageData(image, 0, 0)
      target.width = canvas.current.width
      target.height = canvas.current.height
      target.getContext('2d')!.drawImage(source, 0, 0, target.width, target.height)
    }
    setComparing(on)
  }

  const step = (by: number) => setZoom((now) => zooms[zooms.indexOf(now) + by] ?? now)

  const startPan = (event: PointerEvent<HTMLDivElement>) => {
    const { current } = scroller
    if (!current || zoom === 1 || event.pointerType !== 'mouse' || event.button !== 0) return
    current.setPointerCapture(event.pointerId)
    pan.current = { x: event.clientX, y: event.clientY, left: current.scrollLeft, top: current.scrollTop }
  }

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
    <div className="relative flex size-full min-h-0 flex-col">
      {!photo && <DropArea {...drop} />}
      <div className={photo ? 'flex min-h-0 flex-1 flex-col' : 'hidden'}>
        <div className="relative min-h-0 flex-1 p-3 mid:p-6 mid:pb-3">
          <div ref={viewport} className="size-full">
            <div
              ref={scroller}
              tabIndex={0}
              role="group"
              aria-label={name ? `Canvas, ${name}` : 'Canvas'}
              className={`flex size-full overflow-auto ${zoom > 1 ? 'cursor-grab active:cursor-grabbing' : ''}`}
              onPointerDown={startPan}
              onPointerMove={(event) => {
                if (!pan.current) return
                event.currentTarget.scrollLeft = pan.current.left - (event.clientX - pan.current.x)
                event.currentTarget.scrollTop = pan.current.top - (event.clientY - pan.current.y)
              }}
              onLostPointerCapture={() => (pan.current = undefined)}
            >
              <div
                className="relative m-auto shrink-0 bg-[repeating-conic-gradient(var(--muted)_0_25%,transparent_0_50%)] bg-size-[16px_16px]"
                style={fit && { width: fit.width * zoom, height: fit.height * zoom }}
              >
                <canvas ref={canvas} data-testid="artwork" role="img" aria-label="Artwork" className={`size-full ${shown && !comparing ? '' : 'invisible'}`} />
                <canvas ref={original} data-testid="original" role="img" aria-label="Photo" className={`absolute inset-0 size-full ${comparing ? '' : 'invisible'}`} />
              </div>
            </div>
          </div>
        </div>
        <div className="flex shrink-0 items-center justify-center px-3 pb-2 mid:pb-4">
          <div className="flex items-center gap-1 rounded-xl border bg-background p-1">
            <IconButton label="Zoom out" disabled={zoom === zooms[0]} onClick={() => step(-1)}>
              <MinusIcon />
            </IconButton>
            <Button variant="ghost" className="w-16 tabular-nums" aria-label={zoom === 1 ? 'Zoom: fit' : `Zoom: ${zoom * 100}%, fit`} onClick={() => setZoom(1)}>
              {zoom === 1 ? 'Fit' : `${zoom * 100}%`}
            </Button>
            <IconButton label="Zoom in" disabled={zoom === zooms.at(-1)} onClick={() => step(1)}>
              <PlusIcon />
            </IconButton>
            <span aria-hidden="true" className="mx-1 h-5 w-px bg-border" />
            <Button
              variant="ghost"
              aria-pressed={comparing}
              title="Hold to see the photo"
              className="touch-none"
              onPointerDown={(event) => {
                event.currentTarget.setPointerCapture(event.pointerId)
                compare(true)
              }}
              onLostPointerCapture={() => compare(false)}
              onContextMenu={(event) => event.preventDefault()}
              onKeyDown={(event) => holds(event) && !event.repeat && compare(true)}
              onKeyUp={(event) => holds(event) && compare(false)}
              onBlur={() => compare(false)}
            >
              <SplitSquareHorizontalIcon />
              Compare
            </Button>
          </div>
        </div>
      </div>
      {photo && rendering && (
        <p aria-hidden="true" data-testid="status" className="absolute top-3 left-1/2 -translate-x-1/2 rounded-full border bg-background px-3 py-1 text-xs shadow-sm">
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
