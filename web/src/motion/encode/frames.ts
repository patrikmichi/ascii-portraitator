import type { Frame, Job } from '.'

/** Lets input and painting happen between frames. A timer would be slowed in a hidden tab. */
export function pause(): Promise<void> {
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel()
    port1.onmessage = () => {
      port1.close()
      resolve()
    }
    port2.postMessage(null)
  })
}

/** Frame `index`, unless the job is canceled before or while it is made. */
export async function takeFrame(job: Job, index: number): Promise<Frame> {
  await pause()
  job.signal?.throwIfAborted()
  const image = await job.frame(index)
  job.signal?.throwIfAborted()
  return image
}

/** Draws a frame at `width` by `height` over the background, or over nothing. */
export function painter(context: OffscreenCanvasRenderingContext2D, width: number, height: number, background?: string) {
  return async (image: Frame) => {
    // A background that is not solid must not keep the frame before.
    context.clearRect(0, 0, width, height)
    if (background !== undefined) {
      context.fillStyle = background
      context.fillRect(0, 0, width, height)
    }
    // Pixel data replaces what is under it, a bitmap of it is laid over.
    const source = image instanceof ImageData ? await createImageBitmap(image) : image
    try {
      context.drawImage(source, 0, 0, width, height)
    } finally {
      if (image instanceof ImageData) (source as ImageBitmap).close()
    }
  }
}

export function context2d(width: number, height: number, settings?: CanvasRenderingContext2DSettings) {
  const context = new OffscreenCanvas(width, height).getContext('2d', settings)
  if (!context) throw new Error('This browser cannot draw the frames.')
  return context
}
