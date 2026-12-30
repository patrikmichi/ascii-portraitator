import { expect, test, type Page } from '@playwright/test'
import type {} from './harness'

test.beforeEach(async ({ page }) => {
  await page.goto(new URL('/tests/motion/encode/harness.html', 'http://127.0.0.1:5199').href)
  await page.waitForFunction(() => window.encoder !== undefined)
})

/** Chrome encodes H.264. A Chromium build without it cannot test an MP4. */
async function needsEncoder(page: Page, channel: string | undefined, format: 'mp4' | 'webm') {
  const support = await page.evaluate(
    (format) => window.encoder.checkSupport(format, { width: 640, height: 800, fps: 24 }),
    format,
  )
  test.skip(!channel && !support.supported, support.supported ? '' : support.reason)
  expect(support).toEqual({ supported: true })
}

const report = (name: string, { worst, worstFrame, lean }: { worst: number; worstFrame: number; lean: number[] }) =>
  `${name}: worst frame ${worstFrame} differs by ${worst.toFixed(2)} of 255, red green blue lean ${lean.join(' ')}`

for (const [format, codec, size] of [
  // Odd sides, which H.264 cannot take.
  ['mp4', 'avc', [640, 800]],
  ['webm', 'vp9', [641, 801]],
] as const) {
  test(`the ${format} holds every frame at its size and time, without sound`, async ({ page, channel }) => {
    await needsEncoder(page, channel, format)
    const result = await page.evaluate(async (format) => {
      const { encode, frame, readVideo } = window.encoder
      const done: number[] = []
      const blob = await encode({
        format,
        width: 641,
        height: 801,
        fps: 24,
        count: 72,
        frame: (index) => frame(index, 641, 801),
        progress: (count) => done.push(count),
      })
      // An MP4 is read without the column and row it left out.
      const expected = (index: number) => {
        const source = frame(index, 641, 801)
        if (format === 'webm') return source
        const context = new OffscreenCanvas(640, 800).getContext('2d')!
        context.putImageData(source, 0, 0)
        return context.getImageData(0, 0, 640, 800)
      }
      return { type: blob.type, done, ...(await readVideo(blob, expected)) }
    }, format)
    console.log(report(format, result))
    expect(result.type).toBe(`video/${format}`)
    expect([result.codec, result.frames, result.width, result.height]).toEqual([codec, 72, ...size])
    expect(result.seconds).toBeCloseTo(3, 2)
    expect(Math.max(...result.times.map((time, index) => Math.abs(time - index / 24)))).toBeLessThanOrEqual(0.001)
    expect(result.audioTracks).toBe(0)
    expect(result.worst).toBeLessThanOrEqual(8)
    expect(result.done).toEqual(Array.from({ length: 72 }, (_, i) => i + 1))
  })

  test(`what is transparent in the ${format} takes the background`, async ({ page, channel }) => {
    await needsEncoder(page, channel, format)
    const corner = await page.evaluate(async (format) => {
      const { encode, readVideo } = window.encoder
      const background = new ImageData(64, 64)
      background.data.fill(255)
      for (let i = 0; i < background.data.length; i += 4) background.data.set([200, 40, 40], i)
      const blob = await encode({
        format,
        width: 64,
        height: 64,
        fps: 12,
        count: 12,
        background: '#c82828',
        frame: () => new ImageData(64, 64),
      })
      return (await readVideo(blob, () => background)).worst
    }, format)
    expect(corner).toBeLessThanOrEqual(8)
  })
}

test('a webm keeps a picture that changes everywhere in every frame', async ({ page, channel }) => {
  await needsEncoder(page, channel, 'webm')
  const result = await page.evaluate(async () => {
    const { encode, busy, readVideo } = window.encoder
    const frame = (index: number) => busy(index, 640, 800)
    const blob = await encode({ format: 'webm', width: 640, height: 800, fps: 24, count: 48, frame })
    return readVideo(blob, frame)
  })
  console.log(report('busy webm', result))
  expect(result.worst).toBeLessThanOrEqual(8)
})

test('a webm is aimed at a bitrate where a fixed quantizer is not taken', async ({ page, channel }) => {
  await needsEncoder(page, channel, 'webm')
  const result = await page.evaluate(async () => {
    const { checkSupport, encode, frame, readVideo } = window.encoder
    const modes: (string | undefined)[] = []
    const configure = VideoEncoder.prototype.configure
    VideoEncoder.prototype.configure = function (config) {
      modes.push(config.bitrateMode)
      configure.call(this, config)
    }
    const size = { width: 160, height: 160, fps: 12 }
    const job = { ...size, format: 'webm' as const, count: 6, frame: (index: number) => frame(index, 160, 160) }
    await encode(job)
    const supported = VideoEncoder.isConfigSupported
    VideoEncoder.isConfigSupported = async (config) =>
      config.bitrateMode === 'quantizer' ? { supported: false, config } : supported.call(VideoEncoder, config)
    // Another size, as the answer for the first one is remembered.
    const support = await checkSupport('webm', { width: 176, height: 160, fps: 12 })
    const blob = await encode({ ...job, width: 176 })
    return { modes, support, frames: (await readVideo(blob, (index) => frame(index, 176, 160))).frames }
  })
  expect(result).toEqual({ modes: ['quantizer', 'variable'], support: { supported: true }, frames: 6 })
})

test('a background that lets through leaves no trace of the frame before', async ({ page, channel }) => {
  await needsEncoder(page, channel, 'webm')
  const worst = await page.evaluate(async () => {
    const { encode, readVideo } = window.encoder
    // A white square that moves over nothing.
    const frame = (index: number) => {
      const context = new OffscreenCanvas(64, 64).getContext('2d', { willReadFrequently: true })!
      context.fillStyle = '#fff'
      context.fillRect(index * 16, 0, 16, 16)
      return context.canvas
    }
    const blob = await encode({ format: 'webm', width: 64, height: 64, fps: 12, count: 4, background: 'transparent', frame })
    const expected = (index: number) => {
      const context = new OffscreenCanvas(64, 64).getContext('2d')!
      context.fillRect(0, 0, 64, 64)
      context.drawImage(frame(index), 0, 0)
      return context.getImageData(0, 0, 64, 64)
    }
    return (await readVideo(blob, expected)).worst
  })
  expect(worst).toBeLessThanOrEqual(2)
})

for (const format of ['mp4', 'webm'] as const) {
  test(`the ${format} encoder is released when the job is canceled or fails`, async ({ page, channel }) => {
    await needsEncoder(page, channel, format)
    const result = await page.evaluate(async (format) => {
      const { encode, frame, watchEncoders } = window.encoder
      const encoders = watchEncoders()
      const controller = new AbortController()
      const job = { format, width: 160, height: 160, fps: 12, count: 12 }
      const outcome = (promise: Promise<Blob>) =>
        promise.then(
          () => 'file',
          (error: Error) => error.name,
        )
      const canceled = await outcome(
        encode({
          ...job,
          signal: controller.signal,
          frame: (index) => frame(index, 160, 160),
          progress: () => controller.abort(),
        }),
      )
      const failed = await outcome(
        encode({
          ...job,
          frame: (index) => {
            if (index === 3) throw new RangeError('No frame.')
            return frame(index, 160, 160)
          },
        }),
      )
      return { canceled, failed, states: encoders.map((encoder) => encoder.state) }
    }, format)
    expect(result).toEqual({ canceled: 'AbortError', failed: 'RangeError', states: ['closed', 'closed'] })
  })
}

test('frames are made no faster than the encoder takes them', async ({ page, channel }) => {
  await needsEncoder(page, channel, 'webm')
  const ahead = await page.evaluate(async () => {
    const { encode, frame } = window.encoder
    let taken = 0
    let ahead = 0
    const original = VideoEncoder.prototype.encode
    VideoEncoder.prototype.encode = function (...args) {
      original.apply(this, args)
      taken++
    }
    // Made once, so that asking for a frame costs far less than encoding it.
    const images = [frame(0, 1280, 1600), frame(9, 1280, 1600)]
    await encode({
      format: 'webm',
      width: 1280,
      height: 1600,
      fps: 24,
      count: 72,
      frame: (index) => {
        ahead = Math.max(ahead, index - taken)
        return images[index % 2]!
      },
    })
    return ahead
  })
  // Each frame reaches the encoder before the next one is asked for.
  expect(ahead).toBe(0)
})

test('canceling while a frame is encoded does not count it as done', async ({ page, channel }) => {
  await needsEncoder(page, channel, 'webm')
  const done = await page.evaluate(async () => {
    const { encode, frame } = window.encoder
    const controller = new AbortController()
    const original = VideoEncoder.prototype.encode
    let taken = 0
    VideoEncoder.prototype.encode = function (...args) {
      original.apply(this, args)
      if (++taken === 3) controller.abort()
    }
    const done: number[] = []
    await encode({
      format: 'webm',
      width: 160,
      height: 160,
      fps: 12,
      count: 12,
      signal: controller.signal,
      frame: (index) => frame(index, 160, 160),
      progress: (count) => done.push(count),
    }).catch(() => undefined)
    return done
  })
  expect(done).toEqual([1, 2])
})

/** What the blocks of a GIF say: its frame times, palettes and repeat count. */
function blocks(bytes: number[]) {
  const table = (packed: number) => (packed & 0x80 ? 3 << ((packed & 7) + 1) : 0)
  let at = 13 + table(bytes[10]!)
  const skipData = () => {
    while (bytes[at]) at += bytes[at]! + 1
    at++
  }
  const found = { globalPalette: table(bytes[10]!) > 0, localPalettes: 0, delays: [] as number[], repeat: -1 }
  while (bytes[at] !== 0x3b) {
    if (bytes[at] === 0x21) {
      if (bytes[at + 1] === 0xf9) found.delays.push((bytes[at + 4]! | (bytes[at + 5]! << 8)) * 10)
      if (bytes[at + 1] === 0xff) found.repeat = bytes[at + 16]! | (bytes[at + 17]! << 8)
      at += 2
      skipData()
    } else {
      expect(bytes[at]).toBe(0x2c)
      const packed = bytes[at + 9]!
      if (packed & 0x80) found.localPalettes++
      at += 10 + table(packed) + 1
      skipData()
    }
  }
  return found
}

for (const [fps, delay] of [
  [10, 100],
  [20, 50],
] as const) {
  test(`a GIF at ${fps} frames a second repeats forever with one palette`, async ({ page }) => {
    const result = await page.evaluate(async (fps) => {
      const { encode, frame, difference, readGif } = window.encoder
      const blob = await encode({
        format: 'gif',
        width: 480,
        height: 601,
        fps,
        count: 30,
        frame: (index) => frame(index, 480, 601),
      })
      const images = await readGif(blob)
      return {
        type: blob.type,
        bytes: [...new Uint8Array(await blob.arrayBuffer())],
        size: [images[0]!.width, images[0]!.height],
        frames: images.length,
        worst: Math.max(...images.map((image, index) => difference(image, frame(index, 480, 601)))),
      }
    }, fps)
    console.log(`gif at ${fps}: worst frame differs by ${result.worst.toFixed(2)} of 255`)
    expect(result.type).toBe('image/gif')
    expect([result.frames, ...result.size]).toEqual([30, 480, 601])
    expect(blocks(result.bytes)).toEqual({
      globalPalette: true,
      localPalettes: 0,
      delays: new Array(30).fill(delay),
      repeat: 0,
    })
    expect(result.worst).toBeLessThanOrEqual(8)
  })
}

test('a GIF keeps full transparency only, and clears it between frames', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { encode, readGif } = window.encoder
    // A square that moves over nothing, with a faint and a nearly solid patch beside it.
    const frame = (index: number) => {
      const context = new OffscreenCanvas(64, 64).getContext('2d')!
      context.fillStyle = '#20c060'
      context.fillRect(index * 16, 0, 16, 16)
      context.fillStyle = 'rgb(255 255 255 / 0.2)'
      context.fillRect(0, 32, 16, 16)
      context.fillStyle = 'rgb(255 255 255 / 0.8)'
      context.fillRect(32, 32, 16, 16)
      return context.canvas
    }
    const blob = await encode({ format: 'gif', width: 64, height: 64, fps: 10, count: 3, frame })
    const images = await readGif(blob)
    const alpha = (image: ImageData, x: number, y: number) => image.data[(y * 64 + x) * 4 + 3]
    return images.map((image) => [alpha(image, 8, 8), alpha(image, 24, 8), alpha(image, 8, 40), alpha(image, 40, 40)])
  })
  expect(result).toEqual([
    [255, 0, 0, 255],
    [0, 255, 0, 255],
    [0, 0, 0, 255],
  ])
})

test('a GIF of nothing but transparency can be written', async ({ page }) => {
  const alphas = await page.evaluate(async () => {
    const { encode, readGif } = window.encoder
    const blob = await encode({ format: 'gif', width: 8, height: 8, fps: 10, count: 2, frame: () => new ImageData(8, 8) })
    return (await readGif(blob)).map((image) => Math.max(...image.data.filter((_, i) => i % 4 === 3)))
  })
  expect(alphas).toEqual([0, 0])
})

for (const format of ['mp4', 'webm', 'gif'] as const) {
  test(`canceling the ${format} asks for no further frame and gives no file`, async ({ page, channel }) => {
    if (format !== 'gif') await needsEncoder(page, channel, format)
    const results = await page.evaluate(async (format) => {
      const { encode, frame } = window.encoder
      const run = async (stop: 'frame' | 'progress', after: number) => {
        const controller = new AbortController()
        let asked = 0
        const cancel = (on: typeof stop, at: number) => on === stop && at === after && controller.abort()
        const outcome = await encode({
          format,
          width: 160,
          height: 160,
          fps: 10,
          count: 40,
          signal: controller.signal,
          frame: (index) => {
            cancel('frame', ++asked)
            return frame(index, 160, 160)
          },
          progress: (done) => cancel('progress', done),
        }).then(
          () => 'file',
          (error: Error) => error.name,
        )
        return { outcome, asked }
      }
      // While a frame is made, between two frames, and after the last.
      return [await run('frame', 5), await run('progress', 5), await run('progress', 40)]
    }, format)
    // A GIF reads sixteen frames for its palette before the first one is encoded.
    const before = format === 'gif' ? 16 : 0
    expect(results).toEqual([
      { outcome: 'AbortError', asked: 5 },
      { outcome: 'AbortError', asked: before + 5 },
      { outcome: 'AbortError', asked: before + 40 },
    ])
  })
}

test('a format the browser cannot encode says why, and a GIF still works', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { checkSupport, encode, frame } = window.encoder
    VideoEncoder.isConfigSupported = async (config) => ({ supported: false, config })
    const size = { width: 1281, height: 1601, fps: 24 }
    const job = { ...size, count: 2, frame: (index: number) => frame(index, 1281, 1601) }
    const refused = await encode({ ...job, format: 'mp4' }).catch((error: Error) => error.message)
    const mp4 = await checkSupport('mp4', size)
    const webm = await checkSupport('webm', size)
    const gif = await checkSupport('gif', size)
    const blob = await encode({ ...job, format: 'gif' })
    Object.defineProperty(window, 'VideoEncoder', { value: undefined })
    return { refused, mp4, webm, gif, written: blob.size > 0, without: await checkSupport('webm', size) }
  })
  const reason = 'This browser cannot encode H.264 video at 1280×1600.'
  expect(result).toEqual({
    refused: reason,
    mp4: { supported: false, reason },
    webm: { supported: false, reason: 'This browser cannot encode VP9 video at 1281×1601.' },
    gif: { supported: true },
    written: true,
    without: { supported: false, reason: 'This browser cannot encode video.' },
  })
})

test('an encoder that fails on the way gives its error and no file', async ({ page, channel }) => {
  await needsEncoder(page, channel, 'webm')
  const message = await page.evaluate(async () => {
    const { encode, frame } = window.encoder
    VideoEncoder.prototype.encode = () => {
      throw new DOMException('The encoder gave up.', 'EncodingError')
    }
    return encode({
      format: 'webm',
      width: 160,
      height: 160,
      fps: 12,
      count: 12,
      frame: (index) => frame(index, 160, 160),
    }).then(
      () => 'file',
      (error: Error) => error.message,
    )
  })
  expect(message).toBe('The encoder gave up.')
})
