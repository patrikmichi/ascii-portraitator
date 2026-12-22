/** Mask work on full-size pictures that needs no model, off the page's thread. */
import { decodeImage } from './decode'
import { finishMask, importMask, screenMask, type ScreenOptions, type Size } from './mask'
import type { Mask } from './types'

export type Job =
  | { kind: 'screen'; image: ImageData; options?: ScreenOptions }
  | { kind: 'import'; size: Size; file: Blob }
  /** `file` is a grayscale picture of a model's mask, at any size. */
  | { kind: 'finish'; image: ImageData; file: Blob }

export type JobReply = { mask: Mask } | { error: string }

async function run(job: Job): Promise<Mask> {
  if (job.kind === 'screen') return screenMask(job.image, job.options)
  const picture = await decodeImage(job.file)
  if (job.kind === 'import') return importMask(job.size, picture)
  const data = new Uint8Array(picture.width * picture.height)
  for (let i = 0; i < data.length; i++) data[i] = picture.data[i * 4]!
  return finishMask({ width: picture.width, height: picture.height, data }, job.image)
}

self.onmessage = async ({ data }: MessageEvent<Job>) => {
  try {
    const mask = await run(data)
    self.postMessage({ mask } satisfies JobReply, { transfer: [mask.data.buffer as ArrayBuffer] })
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : String(error) } satisfies JobReply)
  }
}
