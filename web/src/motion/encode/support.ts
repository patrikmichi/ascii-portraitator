/** What a video of each format is made with, and whether this browser can: no encoder is loaded to tell. */
import { Quality, canEncodeVideo } from 'mediabunny'
import type { Size, Support } from '.'

// Characters are fine detail with hard edges, so both get far more bits than camera footage needs.
// VP9 aimed at a bitrate drifts from a picture that changes much from frame to frame, more on some
// systems than on others, so it gets a fixed quantizer, on Chrome's scale of 0 to 255. The bitrate
// is for a browser that does not take one.
export const formats = {
  mp4: { codec: 'avc', name: 'H.264', bitsPerPixel: 0.4, quantizer: undefined, type: 'video/mp4' },
  webm: { codec: 'vp9', name: 'VP9', bitsPerPixel: 0.2, quantizer: 60, type: 'video/webm' },
} as const

export type VideoFormat = keyof typeof formats

export function settings(format: VideoFormat, { width, height, fps }: Size) {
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
