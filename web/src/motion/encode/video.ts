import { BufferTarget, CanvasSource, Mp4OutputFormat, Output, WebMOutputFormat } from 'mediabunny'
import type { Job } from '.'
import { context2d, painter, takeFrame } from './frames'
import { formats, settings, videoSupport, type VideoFormat } from './support'

export async function encodeVideo(job: Job, format: VideoFormat): Promise<Blob> {
  const support = await videoSupport(format, job)
  if (!support.supported) throw new Error(support.reason)

  const { codec, type } = formats[format]
  const { width, height, quality } = settings(format, job)
  const context = context2d(width, height)
  const paint = painter(context, job.width, job.height, job.background ?? '#000')
  const target = new BufferTarget()
  const output = new Output({
    format: format === 'mp4' ? new Mp4OutputFormat({ fastStart: 'in-memory' }) : new WebMOutputFormat(),
    target,
  })
  const source = new CanvasSource(context.canvas, { codec, quality })
  output.addVideoTrack(source, { frameRate: job.fps })

  try {
    await output.start()
    for (let index = 0; index < job.count; index++) {
      await paint(await takeFrame(job, index))
      await source.add(index / job.fps, 1 / job.fps)
      job.signal?.throwIfAborted()
      job.progress?.(index + 1)
    }
    job.signal?.throwIfAborted()
    await output.finalize()
  } catch (error) {
    await output.cancel()
    throw error
  }
  job.signal?.throwIfAborted()
  return new Blob([target.buffer!], { type })
}
