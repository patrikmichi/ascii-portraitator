import { createRenderer, type Photo, type Recipe } from '../../engine'
import { registry } from '../../effects'
import { backed, encodePicture, encodePng, longestEdge, renderGrid, renderPicture, toSvg, toText, type PngSize, type TextStyle } from '../../export'
import { isPicture, type Format } from './formats'

export interface Settings {
  format: Format
  size: PngSize
  transparent: boolean
}

/** Lets the dialog paint what it says before drawing holds the page. */
const painted = () => new Promise<void>((done) => requestAnimationFrame(() => setTimeout(done)))

/**
 * The whole file, or nothing: once `signal` is aborted no file comes out of it. With `copy` the
 * picture is a PNG, as the clipboard takes it, and otherwise looks as the file would.
 */
export async function produce(
  photo: Photo,
  recipe: Recipe,
  { format, size, transparent }: Settings,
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
      const image = await renderPicture(renderer, photo, recipe, { size, format, transparent })
      signal.throwIfAborted()
      blob = await encodePicture(image, copy ? 'png' : format)
    } else if (format === 'grid') {
      const image = await renderGrid(renderer, photo, recipe)
      signal.throwIfAborted()
      blob = await encodePng(image)
    } else if (format === 'svg') {
      const { svg } = await toSvg(renderer, photo, backed(recipe, transparent), { size: longestEdge(size, photo) })
      blob = new Blob([svg], { type: 'image/svg+xml' })
    } else {
      const cells = await renderer.cells(photo, recipe)
      blob = new Blob([toText(cells, recipe.style.id as TextStyle)], { type: 'text/plain' })
    }
    signal.throwIfAborted()
    return blob
  } finally {
    renderer.dispose()
  }
}
