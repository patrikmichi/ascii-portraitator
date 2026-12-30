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

/** Frame `index` of a picture in which every character changes from each frame to the next. */
function busy(index: number, width: number, height: number): ImageData {
  const context = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })!
  context.fillStyle = '#000'
  context.fillRect(0, 0, width, height)
  context.font = '10px monospace'
  context.fillStyle = '#ddd'
  const glyphs = '@#%&8BM$'
  for (let y = 10; y < height; y += 10) {
    for (let x = 0; x < width; x += 6) context.fillText(glyphs[(x * 7 + y * 3 + index) % glyphs.length]!, x, y)
  }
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
  let worstFrame = 0
  // How far each color of the worst frame leans one way: a wrong color matrix or range shows here.
  let lean: number[] = []
  const times: number[] = []
  for await (const { canvas, timestamp } of new CanvasSink(video).canvases()) {
    times.push(timestamp)
    const context = (canvas as OffscreenCanvas).getContext('2d')!
    const actual = context.getImageData(0, 0, width, height)
    const source = expected(frames++)
    const off = difference(actual, source)
    if (off > worst) {
      worst = off
      worstFrame = frames - 1
      lean = [0, 1, 2].map((channel) => {
        let total = 0
        for (let i = channel; i < actual.data.length; i += 4) total += actual.data[i]! - source.data[i]!
        return Math.round((total / (width * height)) * 10) / 10
      })
    }
  }
  return {
    width,
    height,
    frames,
    worst,
    worstFrame,
    lean,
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

const harness = { busy, watchEncoders, checkSupport, encode, frame, difference, readVideo, readGif }

declare global {
  interface Window {
    encoder: typeof harness
  }
}

window.encoder = harness
