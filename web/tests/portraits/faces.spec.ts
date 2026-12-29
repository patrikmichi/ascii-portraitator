import { expect, test } from '@playwright/test'
import { open } from '../rendering/support'

/** The portraits and how many people each shows. */
const portraits = {
  crew: 2,
  curls: 1,
  'dark-on-dark': 1,
  doorway: 1,
  fair: 1,
  'grey-studio': 1,
  'loose-hair': 1,
  overcast: 1,
  'studio-suit': 1,
  'white-beard': 1,
}

test('the faces of the review portraits are found in the model worker', async ({ page }) => {
  await open(page)
  const found = await page.evaluate(async (names) => {
    const { decode, detectFaces } = window.studio
    const counts: Record<string, number> = {}
    for (const name of names) {
      const photo = await decode(await (await fetch(`/tests/portraits/${name}.jpg`)).blob())
      const faces = await detectFaces(photo, new AbortController().signal)
      console.log(name, JSON.stringify(faces))
      counts[name] = faces.length
    }
    const blank = new ImageData(640, 480)
    blank.data.fill(200)
    counts.none = (await detectFaces(blank, new AbortController().signal)).length
    return counts
  }, Object.keys(portraits))
  console.log(JSON.stringify(found))
  expect(found).toEqual({ ...portraits, none: 0 })
})

test('a small face is found anywhere in a wide photo', async ({ page }) => {
  await open(page)
  const found = await page.evaluate(async () => {
    const { decode, detectFaces, engine } = window.studio
    const portrait = await decode(await (await fetch('/tests/portraits/curls.jpg')).blob())
    const height = 52
    const small = engine.resample(portrait, Math.round((portrait.width * height) / portrait.height), height)
    const counts: number[] = []
    for (const [left, top] of [[100, 20], [100, 170], [270, 290], [950, 20], [1290, 170]] as const) {
      const wide = new ImageData(2200, 500)
      for (let i = 0; i < wide.data.length; i++) wide.data[i] = i % 4 === 3 ? 255 : 128
      for (let y = 0; y < height; y++) {
        const row = small.data.subarray(y * small.width * 4, (y + 1) * small.width * 4)
        wide.data.set(row, ((top + y) * wide.width + left) * 4)
      }
      counts.push((await detectFaces(wide, new AbortController().signal)).length)
    }
    return counts
  })
  expect(found).toEqual([1, 1, 1, 1, 1])
})

test('the faces of a photo that is stored sideways or upside down are found once it is turned upright', async ({ page }) => {
  await open(page)
  const results = await page.evaluate(async () => {
    const { decode, detectFaces, engine, headless } = window.studio
    const { withFaces } = await headless()
    const signal = new AbortController().signal
    const upright = await decode(await (await fetch('/tests/portraits/grey-studio.jpg')).blob())
    const faces = await detectFaces(upright, signal)
    const stored = (turn: object) => {
      const { width, height, data } = engine.turnedPhoto({ image: { width: upright.width, height: upright.height, data: upright.data }, turn }).image
      return new ImageData(new Uint8ClampedArray(data), width, height)
    }
    /** How far the eyes that are found lie from where they are upright, as a share of their distance. */
    const off = (found: typeof faces, image: ImageData, turn: object) => {
      const [face] = engine.turnedFaces(found, image, turn)
      if (!face) return Infinity
      const [left, right] = faces[0]!.eyes
      const apart = (i: 0 | 1) => Math.hypot(face.eyes[i].x - faces[0]!.eyes[i].x, face.eyes[i].y - faces[0]!.eyes[i].y)
      return Math.max(apart(0), apart(1)) / Math.hypot(right.x - left.x, right.y - left.y)
    }
    const results: number[] = []
    // As the file holds the photo, and the turn that puts it right.
    for (const [file, turn] of [
      [{ rotate: 270 }, { rotate: 90 }],
      [{ rotate: 90 }, { rotate: 270 }],
      [{ rotate: 180 }, { rotate: 180 }],
      [{ flipY: true }, { flipY: true }],
    ] as const) {
      const image = stored(file)
      results.push(off(await detectFaces(image, signal, turn), image, turn))
      results.push(off((await withFaces({ image, turn })).faces as typeof faces, image, turn))
    }
    return results
  })
  expect(results).toHaveLength(8)
  for (const distance of results) expect(distance).toBeLessThan(0.15)
})

test('an upright photo that is turned for effect keeps the faces it has', async ({ page }) => {
  await open(page)
  const results = await page.evaluate(async () => {
    const { decode, detectFaces, headless } = window.studio
    const { withFaces } = await headless()
    const editor = await import('/src/editor/photo.ts' as string)
    const signal = new AbortController().signal
    const results: { found: number; asked: number[] }[] = []
    for (const name of ['grey-studio', 'crew']) {
      const blob = await (await fetch(`/tests/portraits/${name}.jpg`)).blob()
      const image = await decode(blob)
      const upright = JSON.stringify(await detectFaces(image, signal))
      const opened = await editor.withFaces(await editor.decodePhoto(blob, name), signal)
      const stored = JSON.stringify(opened.photo.faces)
      for (const quarter of [90, 180, 270] as const) {
        const turn = { rotate: quarter }
        const asked = [
          JSON.stringify(await detectFaces(image, signal, turn)) === upright,
          JSON.stringify((await withFaces({ image, turn })).faces) === upright,
          JSON.stringify((await editor.withFaces(opened, signal, quarter)).photo.faces) === stored,
        ]
        results.push({ found: JSON.parse(upright).length, asked: asked.map(Number) })
      }
    }
    return results
  })
  expect(results).toEqual([1, 1, 1, 2, 2, 2].map((found) => ({ found, asked: [1, 1, 1] })))
})

test('faces that stand differently in one photo are each kept, when it is turned', async ({ page }) => {
  await open(page)
  const result = await page.evaluate(async () => {
    const { decode, detectFaces } = window.studio
    const signal = new AbortController().signal
    const read = async (name: string) => decode(await (await fetch(`/tests/portraits/${name}.jpg`)).blob())
    const [crew, studio] = [await read('crew'), await read('grey-studio')]
    // The two beside one another, the second on its head.
    const canvas = new OffscreenCanvas(crew.width + studio.width, Math.max(crew.height, studio.height))
    const context = canvas.getContext('2d', { willReadFrequently: true })!
    context.drawImage(await createImageBitmap(crew), 0, 0)
    context.translate(crew.width + studio.width, studio.height)
    context.rotate(Math.PI)
    context.drawImage(await createImageBitmap(studio), 0, 0)
    const both = context.getImageData(0, 0, canvas.width, canvas.height)
    const eyes = [
      ...(await detectFaces(crew, signal)).map((face) => face.eyes),
      ...(await detectFaces(studio, signal)).map((face) =>
        face.eyes.map(({ x, y }) => ({ x: crew.width + studio.width - x, y: studio.height - y })),
      ),
    ]
    const found = await detectFaces(both, signal, { rotate: 180 })
    const missed = eyes.filter((expected) => {
      const limit = 0.25 * Math.hypot(expected[0]!.x - expected[1]!.x, expected[0]!.y - expected[1]!.y)
      return !found.some((face) => expected.every((eye) => face.eyes.some((o) => Math.hypot(o.x - eye.x, o.y - eye.y) <= limit)))
    })
    const areas = found.map(({ box }) => box.width * box.height)
    return { expected: eyes.length, found: found.length, missed: missed.length, largestFirst: String(areas) === String([...areas].sort((a, b) => b - a)) }
  })
  expect(result).toEqual({ expected: 3, found: 3, missed: 0, largestFirst: true })
})
