import { createRenderer, fitSize, isGraph, isMerged, type Picturable, type Photo } from '../../engine'
import { registry } from '../../effects'
import { backed, fillOf } from '../../export'
import { encode, type Format } from '../../motion/encode'
import { turnedSize } from '../frame/turn'
import { frameCount, secondsOf } from '../motion/recipe'

export interface AnimationSettings {
  format: Format
  /** The longest edge. */
  edge: number
  fps: number
  /** Without a background, which only a GIF can hold. */
  transparent: boolean
}

export const pixelsOf = (photo: Photo, edge: number) => fitSize(photo.crop ?? turnedSize(photo.image, photo.turn), edge)

/** Every frame of one loop drawn and written as a file, or nothing once `signal` is aborted. */
export async function animate(
  photo: Photo,
  recipe: Picturable,
  { format, edge, fps, transparent }: AnimationSettings,
  signal: AbortSignal,
  progress: (done: number, count: number) => void,
): Promise<Blob> {
  // A renderer of its own, so that the preview keeps what it holds.
  const renderer = createRenderer(registry)
  const count = frameCount(secondsOf(recipe), fps)
  const drawn = format === 'gif' ? backed(recipe, transparent) : recipe
  let last: ImageBitmap | undefined
  // A side of a merged picture that stands still is drawn once for all the frames.
  const sides = isMerged(recipe) || isGraph(recipe) ? { owner: 'export', nodes: recipe.nodes.map(({ id }) => id) } : undefined
  try {
    return await encode({
      format,
      ...pixelsOf(photo, edge),
      fps,
      count,
      frame: async (index) => {
        last?.close()
        return (last = await renderer.renderBitmap(photo, drawn, { size: edge, phase: index / count, ...(sides && { sides }) }))
      },
      background: fillOf(renderer, recipe),
      signal,
      progress: (done) => progress(done, count),
    })
  } finally {
    last?.close()
    renderer.dispose()
  }
}
