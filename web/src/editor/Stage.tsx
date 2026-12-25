import { memo, useCallback, useEffect, useRef, useState } from 'react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { RecipeError, type Recipe } from '../engine'
import { Dock, type DockProps } from './Dock'
import { DropArea, type DropProps } from './DropArea'
import type { EditorPhoto } from './photo'
import { createPreview, supportsWebGl2 } from './preview'

const previewLimit = 1400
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

/** Why there is no current rendering: it failed, the style's settings cannot be drawn, or the context is gone. */
type Problem = { failure: string } | 'refused' | 'lost'

interface Props extends DropProps, DockProps {
  photo: EditorPhoto | undefined
  recipe: Recipe
  /** Why the style's settings cannot be drawn, or undefined once they can. */
  onStyleError(message: string | undefined): void
}

export const Stage = memo(function Stage(props: Props) {
  const { photo, name, recipe, onStyleError, opening, dragging, onOpen, onSample } = props
  const [viewport, box] = useBox()
  const [comparing, setComparing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [slow, setSlow] = useState(false)
  const [problem, setProblem] = useState<Problem>()
  const [drawn, setDrawn] = useState<ImageData>()
  const canvas = useRef<HTMLCanvasElement>(null)
  const original = useRef<HTMLCanvasElement>(null)
  const preview = useRef<ReturnType<typeof createPreview>>(undefined)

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

  let fit: Size | undefined
  // The stage has no size until it is shown, and nothing is worth drawing for it.
  if (image && box?.width && box.height) {
    const scale = Math.min(box.width / image.width, box.height / image.height)
    fit = { width: Math.floor(image.width * scale), height: Math.floor(image.height * scale) }
  }
  const size = fit
    ? Math.min(previewLimit, Math.max(64, Math.round(Math.max(fit.width, fit.height) * devicePixelRatio)))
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
      {!photo && <DropArea {...props} />}
      <div className={photo ? 'flex min-h-0 flex-1 flex-col' : 'hidden'}>
        <div className="relative min-h-0 flex-1 px-7 pt-7 pb-3 narrow:p-3 short:p-2.5">
          <div ref={viewport} role="group" aria-label={name ? `Canvas, ${name}` : 'Canvas'} className="flex size-full overflow-hidden">
            <div
              className="relative m-auto shrink-0 bg-[repeating-conic-gradient(var(--muted)_0_25%,transparent_0_50%)] bg-size-[16px_16px]"
              style={fit}
            >
              <canvas ref={canvas} data-testid="artwork" role="img" aria-label="Artwork" className={`size-full ${shown && !comparing ? '' : 'invisible'}`} />
              <canvas ref={original} data-testid="original" role="img" aria-label="Photo" className={`absolute inset-0 size-full ${comparing ? '' : 'invisible'}`} />
            </div>
          </div>
        </div>
        <div className="flex shrink-0 justify-center pb-4.5 narrow:pb-2.5 short:pb-2">
          {photo && <Dock {...props} onOpen={onOpen} onSample={onSample} comparing={comparing} onCompare={compare} />}
        </div>
      </div>
      {photo && comparing && (
        <p className="pointer-events-none absolute top-4 left-1/2 z-10 -translate-x-1/2 rounded-full bg-black/75 px-3 py-1 text-xs whitespace-nowrap text-white">
          Original photo
        </p>
      )}
      {photo && rendering && !comparing && (
        <p aria-hidden="true" data-testid="status" className="absolute top-4 left-1/2 -translate-x-1/2 rounded-full border bg-background px-3 py-1 text-xs shadow-sm">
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
