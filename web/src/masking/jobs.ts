/** Mask work on full-size pictures that needs no model, off the page's thread. */
import { decodeImage } from './decode'
import { buffers, finishMask, handed, importMask, screenMask, type ScreenOptions, type Size } from './mask'
import type { CutMask, Mask } from './types'

export type Job =
  | { kind: 'screen'; image: ImageData; options?: ScreenOptions }
  | { kind: 'import'; size: Size; file: Blob }
  /** `file` is a grayscale picture of a model's mask, at any size. */
  | { kind: 'finish'; image: ImageData; file: Blob }
  /** A mask the page already has, such as a saved project's. */
  | { kind: 'take'; mask: Mask }

export type JobReply = { mask: CutMask } | { error: string }

async function run(job: Job): Promise<Mask> {
  if (job.kind === 'take') return job.mask
  if (job.kind === 'screen') return screenMask(job.image, job.options)
  const picture = await decodeImage(job.file)
  if (job.kind === 'import') return importMask(job.size, picture)
  const data = new Uint8Array(picture.width * picture.height)
  for (let i = 0; i < data.length; i++) data[i] = picture.data[i * 4]!
  return finishMask({ width: picture.width, height: picture.height, data }, job.image)
}

self.onmessage = async ({ data }: MessageEvent<Job>) => {
  try {
    const mask = handed(await run(data))
    self.postMessage({ mask } satisfies JobReply, { transfer: buffers(mask) })
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : String(error) } satisfies JobReply)
  }
}
