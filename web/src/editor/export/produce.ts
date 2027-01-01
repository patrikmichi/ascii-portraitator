import { createRenderer, isGraph, type AnyRecipe, type Picturable, type Photo, type Renderer } from '../../engine'
import { registry } from '../../effects'
import { backed, encodePicture, encodePng, longestEdge, renderGrid, renderPicture, toSvg, renderText, type PngSize } from '../../export'
import { isPicture, writtenLook, type Format } from './formats'

export interface Settings {
  format: Format
  size: PngSize
  transparent: boolean
  /** The layer a text holds, the topmost that is text by default. */
  layer?: number | undefined
  /** Where in its loop a picture file holds a moving picture; absent for the still one. */
  phase?: number | undefined
}

/** Lets the dialog paint what it says before drawing holds the page. */
const painted = () => new Promise<void>((done) => requestAnimationFrame(() => setTimeout(done)))

/** The renderer drawing at one moment of the loop. */
const framed = (renderer: Renderer, phase: number | undefined): Renderer =>
  phase === undefined
    ? renderer
    : Object.create(renderer, { render: { value: (...[photo, recipe, options]: Parameters<Renderer['render']>) => renderer.render(photo, recipe, { ...options, phase }) } })

/**
 * The whole file, or nothing: once `signal` is aborted no file comes out of it. With `copy` the
 * picture is a PNG, as the clipboard takes it, and otherwise looks as the file would.
 */
export async function produce(
  photo: Photo,
  recipe: Picturable,
  { format, size, transparent, layer, phase }: Settings,
  signal: AbortSignal,
  copy = false,
): Promise<Blob> {
  await painted()
  signal.throwIfAborted()
  // A renderer of its own, so that a large export does not stay in the preview's memory.
  const renderer = createRenderer(registry)
  try {
    let blob: Blob
    if (isPicture(format)) {
      const image = await renderPicture(framed(renderer, phase), photo, recipe, { size, format, transparent })
      signal.throwIfAborted()
      blob = await encodePicture(image, copy ? 'png' : format)
    } else if (format === 'grid') {
      if (isGraph(recipe)) throw new Error('The style grid shows one look, not a canvas of nodes.')
      const image = await renderGrid(renderer, photo, recipe)
      signal.throwIfAborted()
      blob = await encodePng(image)
    } else if (format === 'svg') {
      const look = isGraph(recipe) ? writtenLook(format, recipe, photo)! : recipe
      const { svg } = await toSvg(renderer, photo, backed(look, transparent) as AnyRecipe, { size: longestEdge(size, photo), phase })
      blob = new Blob([svg], { type: 'image/svg+xml' })
    } else {
      const look = isGraph(recipe) ? writtenLook('text', recipe, photo)! : recipe
      blob = new Blob([await renderText(renderer, photo, look, layer, phase)], { type: 'text/plain' })
    }
    signal.throwIfAborted()
    return blob
  } finally {
    renderer.dispose()
  }
}
