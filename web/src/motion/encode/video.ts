import { BufferTarget, CanvasSource, Mp4OutputFormat, Output, Quality, WebMOutputFormat, canEncodeVideo } from 'mediabunny'
import type { Job, Size, Support } from '.'
import { context2d, painter, takeFrame } from './frames'

// Characters are fine detail with hard edges, so both get far more bits than camera footage needs.
// VP9 aimed at a bitrate drifts from a picture that changes much from frame to frame, more on some
// systems than on others, so it gets a fixed quantizer, on Chrome's scale of 0 to 255. The bitrate
// is for a browser that does not take one.
const formats = {
  mp4: { codec: 'avc', name: 'H.264', bitsPerPixel: 0.25, quantizer: undefined, type: 'video/mp4' },
  webm: { codec: 'vp9', name: 'VP9', bitsPerPixel: 0.2, quantizer: 120, type: 'video/webm' },
} as const

type VideoFormat = keyof typeof formats

function settings(format: VideoFormat, { width, height, fps }: Size) {
  // H.264 takes only even sides, and Chrome on macOS shows a VP9 video with odd ones unlike its source.
  ;[width, height] = [width - (width % 2), height - (height % 2)]
  const { bitsPerPixel, quantizer } = formats[format]
  const bitrate = Math.round(width * height * fps * bitsPerPixel)
  return { width, height, quality: new Quality({ bitrate, quantizer }) }
}

export async function videoSupport(format: VideoFormat, size: Size): Promise<Support> {
  if (typeof VideoEncoder === 'undefined') return { supported: false, reason: 'This browser cannot encode video.' }
  const { codec, name } = formats[format]
  const config = settings(format, size)
  if (await canEncodeVideo(codec, { ...config, frameRate: size.fps })) return { supported: true }
  return { supported: false, reason: `This browser cannot encode ${name} video at ${config.width}×${config.height}.` }
}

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
