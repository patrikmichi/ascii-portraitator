import { renumbered } from '../../../src/editor/flow/positions'
import { inflateSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { pictureSize, readProject, writeProject, type Decode } from '../../../src/editor/project/file'
import { parseRecipe } from '../../../src/effects'
import { checkCrop, type Bitmap } from '../../../src/engine'
import { encodePng } from '../../../src/export'

/** Reads the PNG that `encodePng` writes. */
const decode: Decode = async (blob) => {
  const bytes = Buffer.from(await blob.arrayBuffer())
  const idat: Buffer[] = []
  let width = 0
  let height = 0
  for (let at = 8; at < bytes.length; at += 12 + bytes.readUInt32BE(at)) {
    const type = bytes.toString('latin1', at + 4, at + 8)
    const data = bytes.subarray(at + 8, at + 8 + bytes.readUInt32BE(at))
    if (type === 'IHDR') [width, height] = [data.readUInt32BE(0), data.readUInt32BE(4)]
    if (type === 'IDAT') idat.push(data)
  }
  const raw = inflateSync(Buffer.concat(idat))
  const stride = width * 4
  const pixels = new Uint8ClampedArray(height * stride)
  for (let y = 0; y < height; y++) {
    for (let i = 0; i < stride; i++) {
      pixels[y * stride + i] = (raw[y * (stride + 1) + 1 + i]! + (y ? pixels[(y - 1) * stride + i]! : 0)) & 255
    }
  }
  return { width, height, data: pixels }
}

const picture = (width: number, height: number, pixel: (x: number, y: number) => number[]): Bitmap => ({
  width,
  height,
  data: Uint8ClampedArray.from(
    Array.from({ length: width * height }, (_, i) => pixel(i % width, Math.floor(i / width))).flat(),
  ),
})

const png = async (image: Bitmap) => `data:image/png;base64,${Buffer.from(await (await encodePng(image)).arrayBuffer()).toString('base64')}`

const file = (content: unknown) => new Blob([JSON.stringify(content)])

describe('projects', () => {
  const image = picture(200, 100, (x, y) => [x, y, 7, 255])
  const mask = { width: 200, height: 100, data: Uint8Array.from({ length: 20_000 }, (_, i) => i % 256) }
  const recipe = parseRecipe({ version: 1, style: { id: 'braille' } })

  it('open again with the photo, mask, crop and look they were saved with', async () => {
    const frame = { aspect: '1:1' as const, crop: { x: -3, y: 2, width: 90, height: 90 } }
    const saved = { name: 'me.jpg', mask, cutout: true, frame, recipe }
    const opened = await readProject(await writeProject(image, saved), decode)
    const { photo, ...rest } = opened
    expect(rest).toEqual(saved)
    expect((await decode(photo)).data).toEqual(image.data)
  })

  it('open again with a crop of no fixed shape', async () => {
    const frame = { aspect: 'free' as const, crop: { x: 3, y: 2, width: 57, height: 91 } }
    const saved = { name: 'me.jpg', mask: undefined, cutout: false, frame, recipe }
    expect((await readProject(await writeProject(image, saved), decode)).frame).toEqual(frame)
  })

  it('open again turned as they were saved, with the crop in the turned picture', async () => {
    const frame = { aspect: 'free' as const, crop: { x: 3, y: 150, width: 90, height: 45 } }
    const turn = { rotate: 90 as const, flipX: true, straighten: -12.5 }
    const saved = { name: 'me.jpg', mask: undefined, cutout: false, frame, turn, recipe }
    const written = await writeProject(image, saved)
    expect(await readProject(written, decode)).toMatchObject({ frame, turn })
    const damaged = { ...JSON.parse(await written.text()), turn: { rotate: 45 } }
    await expect(readProject(file(damaged), decode)).rejects.toThrow('damaged')
  })

  it('keep the background picture', async () => {
    const own = picture(30, 20, (x, y) => [x, y, 200, 255])
    const saved = { name: 'me.jpg', mask: undefined, cutout: false, frame: undefined, picture: own, recipe }
    const opened = await readProject(await writeProject(image, saved), decode)
    expect(opened.picture!.data).toEqual(own.data)
  })

  it('open with a crop too large to draw brought within what the renderer takes', async () => {
    const frame = { aspect: 'free' as const, crop: { x: -100_000, y: 0, width: 200_000, height: 25_000 } }
    const saved = { name: 'me.jpg', mask: undefined, cutout: false, frame, recipe }
    const { crop } = (await readProject(await writeProject(image, saved), decode)).frame!
    expect([crop.width, crop.height]).toEqual([800, 100])
    expect(() => checkCrop(crop, image)).not.toThrow()
  })

  it('from version 0.4.0 open with a crop grown past what the renderer takes brought within it', async () => {
    // A panorama whose subject reaches both ends: the square around it, widened to 6 to 1, is 3600 across.
    const panorama = picture(600, 100, () => [1, 2, 3, 255])
    const subject = picture(600, 100, () => [255, 255, 255, 255])
    const old = file({
      format: 'ascii-portraitator',
      version: 1,
      photo: { name: 'wide', png: await png(panorama) },
      edit: { mask: await png(subject), frame: null },
      aspect: 'original',
      style: 'braille',
    })
    const { crop } = (await readProject(old, decode)).frame!
    expect([crop.width, crop.height]).toEqual([2400, 400])
    expect(() => checkCrop(crop, panorama)).not.toThrow()
  })

  /** A file as version 0.4.0 wrote it: the subject is the rectangle from 40,20 to 120,100. */
  const version1 = async (changes: Record<string, unknown> = {}, frame: unknown = null) => {
    const opacity = picture(200, 100, (x, y) => [255, 255, 255, x >= 40 && x < 120 && y >= 20 ? 255 : 0])
    return file({
      format: 'ascii-portraitator',
      version: 1,
      photo: { name: 'old', width: 2000, height: 1000, png: await png(image) },
      edit: { mask: await png(opacity), frame },
      palette: { background: '#2c0842', ink: '#f7faff', accent: null },
      grid: ['ascii'],
      style: 'dense',
      size: 2000,
      columns: null,
      colorMode: 'palette',
      paletteSize: 8,
      aspect: '1:1',
      maskEnabled: true,
      ...changes,
    })
  }

  it('from version 0.4.0 keep their cutout, style and colors, framed as it framed them', async () => {
    const opened = await readProject(await version1(), decode)
    expect(opened.name).toBe('old')
    expect(opened.cutout).toBe(true)
    expect(opened.mask!.data[20 * 200 + 40]).toBe(255)
    expect(opened.mask!.data[0]).toBe(0)
    expect(opened.recipe.style).toMatchObject({ id: 'ascii', params: { columns: 228 } })
    expect(opened.recipe.color).toMatchObject({ background: '#2C0842', ink: '#F7FAFF' })
    expect(opened.recipe.color.accent).toBeUndefined()
    expect(opened.recipe.adjust.auto).toBe(false)
    // A subject of 80 × 80 with a margin of 4 on each side.
    expect(opened.frame).toEqual({ aspect: '1:1', crop: { x: 36, y: 16, width: 88, height: 88 } })
  })

  it('from version 0.4.0 keep a crop locked by hand', async () => {
    const locked = { base: { x: 40, y: 0, size: 100 }, x: 20, y: 0, zoom: 200 }
    const opened = await readProject(await version1({ aspect: '16:9' }, locked), decode)
    expect(opened.frame!.crop.width).toBeCloseTo(50 * (16 / 9))
    expect(opened.frame!.crop.height).toBe(50)
    expect(opened.frame!.crop.x + opened.frame!.crop.width / 2).toBe(100)
    expect(opened.frame!.crop.y).toBe(25)
  })

  it('from version 0.4.0 without a cutout show the middle of the photo', async () => {
    const opened = await readProject(await version1({ maskEnabled: false }), decode)
    expect([opened.cutout, opened.mask]).toEqual([false, undefined])
    expect(opened.frame!.crop).toEqual({ x: 50, y: 0, width: 100, height: 100 })
  })

  it('open with every branch, its switched off effects and the places of the nodes', async () => {
    const other = parseRecipe({ version: 1, style: { id: 'dither' } })
    const bypassed = parseRecipe({ version: 1, style: { id: 'ascii' }, post: [{ id: 'grain' }] }).post
    const saved = {
      name: 'me.jpg',
      mask: undefined,
      cutout: false,
      frame: undefined,
      recipe: other,
      branches: { branches: [recipe, other], selected: 1, bypassed: [[...bypassed], []] },
      positions: { '2:output': { x: 40, y: -8 } },
    }
    const written = await writeProject(image, saved)
    expect(JSON.parse(await written.text()).version).toBe(3)
    const { photo: _, ...opened } = await readProject(written, decode)
    expect(opened).toEqual(saved)
  })

  it('stay version 2 with one branch', async () => {
    const saved = { name: 'me.jpg', mask: undefined, cutout: false, frame: undefined, recipe, branches: { branches: [recipe], selected: 0 } }
    const written = JSON.parse(await (await writeProject(image, saved)).text())
    expect(written.version).toBe(2)
    expect(written.branches).toBeUndefined()
  })

  const single = { name: 'me.jpg', mask: undefined, cutout: false, frame: undefined, recipe }

  it('keep the switched off effects and the places of the nodes of one branch', async () => {
    const bypassed = parseRecipe({ version: 1, style: { id: 'ascii' }, post: [{ id: 'grain' }] }).post
    const saved = { ...single, branches: { branches: [recipe], selected: 0, bypassed: [bypassed] }, positions: { '1:output': { x: 40, y: -8 } } }
    const written = await writeProject(image, saved)
    // Still a version 2 file: who does not know these two fields draws the same picture.
    expect(JSON.parse(await written.text())).toMatchObject({ version: 2, bypassed, positions: saved.positions })
    const { photo: _, ...opened } = await readProject(written, decode)
    expect(opened).toEqual(saved)
  })

  it('of version 2 open with fields they do not know', async () => {
    const good = JSON.parse(await (await writeProject(image, single)).text())
    expect((await readProject(file({ ...good, later: { seconds: 3 } }), decode)).recipe).toEqual(recipe)
  })

  it('name the places of nodes by the ids their branches are opened with', () => {
    const place = { x: 1, y: 2 }
    expect(renumbered({ photo: place, '1:output': place, '3:style:0': place }, [3])).toEqual({ photo: place, '1:style:0': place })
  })

  it('are refused with the reason', async () => {
    const good = JSON.parse(await (await writeProject(image, { name: 'me', mask, cutout: true, frame: undefined, recipe })).text())
    const small = await png(picture(2, 2, () => [0, 0, 0, 255]))
    for (const [content, reason] of [
      ['not json', 'damaged'],
      [{ ...good, format: 'other' }, 'damaged'],
      [{ ...good, version: 5 }, 'newer version'],
      [{ ...good, version: 4 }, 'cannot draw'],
      [{ ...good, version: 3 }, 'cannot draw'],
      [{ ...good, version: 3, branches: [good.recipe, good.recipe], selected: 0, positions: { photo: { x: 'left' } } }, 'cannot draw'],
      [{ ...good, photo: 'https://example.test/x.png' }, 'damaged'],
      [{ ...good, mask: small }, 'damaged'],
      [{ ...good, frame: { aspect: '1:1', crop: { x: 0, y: 0, width: 0, height: 1 } } }, 'damaged'],
      [{ ...good, recipe: { version: 1, style: { id: 'none' } } }, 'cannot draw'],
    ] as const) {
      await expect(readProject(file(content), decode), reason).rejects.toThrow(reason)
    }
  })
})

describe('the size of a picture', () => {
  /** A PNG and a JPEG that only claim to be huge. */
  const png = (width: number, height: number) => {
    const bytes = Buffer.alloc(33)
    bytes.write('\x89PNG\r\n\x1a\n', 'latin1')
    bytes.writeUInt32BE(13, 8)
    bytes.write('IHDR', 12, 'latin1')
    bytes.writeUInt32BE(width, 16)
    bytes.writeUInt32BE(height, 20)
    return bytes
  }
  const jpeg = (width: number, height: number) => {
    const size = [height >> 8, height & 255, width >> 8, width & 255]
    return Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc2, 0, 11, 8, ...size, 1, 1, 0x11, 0])
  }

  it('is read from the header of a PNG and of a JPEG', async () => {
    expect(await pictureSize(new Blob([png(30_000, 20)]))).toEqual({ width: 30_000, height: 20 })
    expect(await pictureSize(new Blob([jpeg(640, 480)]))).toEqual({ width: 640, height: 480 })
    expect(await pictureSize(new Blob(['GIF89a']))).toBeUndefined()
  })

  it('is refused before any pixel is decoded when the editor cannot hold it', async () => {
    let decoded = 0
    const counted: Decode = async () => {
      decoded++
      return { width: 1, height: 1, data: new Uint8ClampedArray(4) }
    }
    for (const [type, bytes] of [['png', png(30_000, 30_000)], ['jpeg', jpeg(60_000, 4)]] as const) {
      const project = file({
        format: 'ascii-portraitator',
        version: 2,
        name: 'huge',
        photo: `data:image/${type};base64,${bytes.toString('base64')}`,
      })
      await expect(readProject(project, counted)).rejects.toThrow('damaged')
    }
    expect(decoded).toBe(0)
  })
})
