/**
 * The canvas of nodes alone, with a sample photo, and the history that the editor around it would
 * keep: what is changed step by step can be undone, and a drag is one step.
 */
import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Toaster } from '../../../src/components/ui/sonner'
import { TooltipProvider } from '../../../src/components/ui/tooltip'
import { CanvasScreen } from '../../../src/editor/canvas/CanvasScreen'
import type { Canvas } from '../../../src/editor/canvas/types'
import { createClock } from '../../../src/editor/motion/clock'
import { decodePhoto, type EditorPhoto } from '../../../src/editor/photo'
import type { Bitmap } from '../../../src/engine'
import '../../../src/index.css'
import { forty, sample, twenty } from './graphs'

const asked = new URL(location.href).searchParams
const theme = asked.get('theme') === 'light' ? 'light' : 'dark'
document.documentElement.classList.toggle('dark', theme === 'dark')

const starts = { empty: { version: 3 as const, nodes: [] }, sample, twenty, forty }

async function loadPhoto(): Promise<EditorPhoto> {
  const { photo } = await decodePhoto(await (await fetch('/samples/curls.jpg')).blob(), 'Back light')
  const found = await createImageBitmap(await (await fetch('/samples/curls-mask.png')).blob())
  const { width, height } = photo.image
  const context = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })!
  context.drawImage(found, 0, 0, width, height)
  const { data } = context.getImageData(0, 0, width, height)
  return { ...photo, mask: { width, height, data: Uint8Array.from({ length: width * height }, (_, i) => data[i * 4]!) } }
}

interface History {
  canvas: Canvas
  past: Canvas[]
  future: Canvas[]
  /** The canvas before the drag under way. */
  before?: Canvas | undefined
}

declare global {
  interface Window {
    canvasHarness: {
      canvas(): Canvas
      steps(): number
      undo(): void
      exported: string[]
    }
  }
}

const exported: string[] = []
const clock = createClock()

function Harness() {
  const [history, setHistory] = useState<History>({ canvas: { graph: starts[(asked.get('start') ?? 'sample') as keyof typeof starts], positions: {} }, past: [], future: [] })
  const [photo, setPhoto] = useState<EditorPhoto>()
  const [pictures, setPictures] = useState<Readonly<Record<string, Bitmap>>>({})
  useEffect(() => void loadPhoto().then(setPhoto), [])

  const undo = () =>
    setHistory((now) => (now.past.length ? { canvas: now.past.at(-1)!, past: now.past.slice(0, -1), future: [now.canvas, ...now.future] } : now))
  useEffect(() => {
    window.canvasHarness = { canvas: () => history.canvas, steps: () => history.past.length, undo, exported }
  })

  return (
    <CanvasScreen
      canvas={history.canvas}
      revision={history.canvas}
      photo={photo}
      pictures={pictures}
      clock={clock}
      theme={theme}
      onChange={(canvas, transient) =>
        setHistory((now) => {
          if (transient) return { ...now, canvas, before: now.before ?? now.canvas }
          const from = now.before ?? now.canvas
          const same = JSON.stringify(from) === JSON.stringify(canvas)
          return { canvas, past: same ? now.past : [...now.past, from], future: same ? now.future : [] }
        })
      }
      backdrop={{ choose: () => {}, remove: () => {} }}
      onAddPicture={async (file) => {
        const bitmap = await createImageBitmap(file)
        const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')!
        context.drawImage(bitmap, 0, 0)
        const name = file.name.slice(0, 40)
        const picture = context.getImageData(0, 0, bitmap.width, bitmap.height)
        setPictures((now) => ({ ...now, [name]: picture }))
        return name
      }}
      onOpenPhoto={() => {}}
      onUndo={() => {}}
      onZoom={() => {}}
      onExport={(id) => exported.push(id)}
    />
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <TooltipProvider>
      <Harness />
      <Toaster />
    </TooltipProvider>
  </StrictMode>,
)
