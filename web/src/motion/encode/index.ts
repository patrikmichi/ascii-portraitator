export type Format = 'mp4' | 'webm' | 'gif'

export type Frame = CanvasImageSource | ImageData

export interface Size {
  width: number
  height: number
  fps: number
}

export interface Job extends Size {
  format: Format
  count: number
  /** Frame `index` of `count`, read before the next one is asked for. It may be asked for twice. */
  frame: (index: number) => Frame | Promise<Frame>
  /** Fills what is transparent in an MP4 or WebM, which have no alpha. A GIF keeps it. */
  background?: string
  signal?: AbortSignal
  /** The number of frames encoded so far. */
  progress?: (done: number) => void
}

export type Support = { supported: true } | { supported: false; reason: string }

/** Whether this browser can encode a file of this format and size. */
export async function checkSupport(format: Format, size: Size): Promise<Support> {
  if (format === 'gif') return { supported: true }
  const check = await import('./support')
  return check.videoSupport(format, size)
}

/**
 * The frames as one file, without sound. A video has even sides: an odd one loses its last row or
 * column. Rejects with the signal's reason when canceled.
 */
export async function encode(job: Job): Promise<Blob> {
  job.signal?.throwIfAborted()
  if (job.format === 'gif') return (await import('./gif')).encodeGif(job)
  return (await import('./video')).encodeVideo(job, job.format)
}
