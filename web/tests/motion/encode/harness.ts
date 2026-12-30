import { ALL_FORMATS, BlobSource, CanvasSink, Input } from 'mediabunny'
import { checkSupport, encode } from '../../../src/motion/encode'

/** Frame `index`: rows of colored characters on a dark ground, moving with the index. */
function frame(index: number, width: number, height: number, clear = false): ImageData {
  const context = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })!
  if (!clear) {
    context.fillStyle = '#101014'
    context.fillRect(0, 0, width, height)
  }
  context.font = '14px monospace'
  const glyphs = '@%#*+=-:. '
  for (let row = 0; row * 14 < height / 2; row++) {
    for (let column = 0; column * 9 < width; column++) {
      context.fillStyle = `hsl(${(column * 4 + index * 5) % 360} 40% 70%)`
      context.fillText(glyphs[(row + column + index) % glyphs.length]!, column * 9, row * 14 + 12)
    }
  }
  // A block that says which frame this is.
  context.fillStyle = '#e8e0d0'
  context.fillRect((index * 7) % (width - 40), height * 0.7, 40, 40)
  return context.getImageData(0, 0, width, height)
}

/** Average difference of the color bytes. */
function difference(a: ImageData, b: ImageData): number {
  let total = 0
  for (let i = 0; i < a.data.length; i += 4) {
    for (let channel = 0; channel < 3; channel++) total += Math.abs(a.data[i + channel]! - b.data[i + channel]!)
  }
  return total / ((a.data.length / 4) * 3)
}

async function readVideo(blob: Blob, expected: (index: number) => ImageData) {
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(blob) })
  const video = (await input.getPrimaryVideoTrack())!
  const width = await video.getDisplayWidth()
  const height = await video.getDisplayHeight()
  let frames = 0
  let worst = 0
  const times: number[] = []
  for await (const { canvas, timestamp } of new CanvasSink(video).canvases()) {
    times.push(timestamp)
    const context = (canvas as OffscreenCanvas).getContext('2d')!
    worst = Math.max(worst, difference(context.getImageData(0, 0, width, height), expected(frames++)))
  }
  return {
    width,
    height,
    frames,
    worst,
    times,
    seconds: await input.computeDuration(),
    codec: await video.getCodec(),
    audioTracks: (await input.getAudioTracks()).length,
  }
}

/** Every frame of a GIF as the browser draws it. */
async function readGif(blob: Blob): Promise<ImageData[]> {
  const decoder = new ImageDecoder({ type: 'image/gif', data: await blob.arrayBuffer() })
  await decoder.tracks.ready
  await decoder.completed
  const images: ImageData[] = []
  for (let frameIndex = 0; frameIndex < decoder.tracks.selectedTrack!.frameCount; frameIndex++) {
    const { image } = await decoder.decode({ frameIndex })
    const context = new OffscreenCanvas(image.displayWidth, image.displayHeight).getContext('2d')!
    context.drawImage(image, 0, 0)
    image.close()
    images.push(context.getImageData(0, 0, context.canvas.width, context.canvas.height))
  }
  return images
}

/** Every video encoder set up from now on. */
function watchEncoders(): VideoEncoder[] {
  const encoders: VideoEncoder[] = []
  const configure = VideoEncoder.prototype.configure
  VideoEncoder.prototype.configure = function (config) {
    encoders.push(this)
    configure.call(this, config)
  }
  return encoders
}

const harness = { watchEncoders, checkSupport, encode, frame, difference, readVideo, readGif }

declare global {
  interface Window {
    encoder: typeof harness
  }
}

window.encoder = harness
