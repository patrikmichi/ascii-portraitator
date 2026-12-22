import { expect, test } from '@playwright/test'
import { open } from '../rendering/support'

/** The portraits and how many people each shows. */
const portraits = {
  crew: 2,
  curls: 1,
  'dark-on-dark': 1,
  doorway: 1,
  'grey-studio': 1,
  'loose-hair': 1,
  overcast: 1,
  street: 1,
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
