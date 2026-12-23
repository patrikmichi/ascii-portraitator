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
