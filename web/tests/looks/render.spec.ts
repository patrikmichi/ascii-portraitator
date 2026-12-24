import { expect, test } from '@playwright/test'
import { save } from '../rendering/support'
import { clear, open, portraits } from './support'

/** Looks drawn by one test, which keeps each test short. */
const together = 6
/** As many tests as 40 looks need. Those past the last look have nothing to do. */
const parts = Math.ceil(40 / together)

for (let part = 0; part < parts; part++) {
  test(`looks render at 1400px and 4096px, part ${part + 1}`, async ({ page }) => {
    await open(page)
    const sizes = await page.evaluate(
      async ({ from, to }) => {
        const { looks, render } = window.gallery
        const sizes: Record<string, number[]> = {}
        for (const { id, recipe } of looks.slice(from, to)) {
          sizes[id] = []
          for (const size of [1400, 4096]) {
            const { width, height } = await render('grey-studio', recipe, size)
            sizes[id].push(Math.max(width, height))
          }
        }
        return sizes
      },
      { from: part * together, to: (part + 1) * together },
    )
    for (const [id, longest] of Object.entries(sizes)) expect(longest, id).toEqual([1400, 4096])
  })
}

const seeds = Array.from({ length: 100 }, (_, seed) => seed)

// Each portrait of these takes ten of the 100 seeds, and a look moves to another portrait each time it comes up again.
for (const [index, portrait] of portraits.entries()) {
  test(`no shuffled look renders nearly flat, ${portrait}`, async ({ page }) => {
    clear('shuffle/', (file) => file.startsWith(`${portrait}--`))
    await open(page)
    const { ranges, images } = await page.evaluate(
      async ({ portrait, seeds }) => {
        const { looks, shuffle, render, range, thumbnail } = window.gallery
        const ranges: [string, number][] = []
        const images: [string, string][] = []
        for (const seed of seeds) {
          const look = looks[seed % looks.length]!
          const image = await render(portrait, shuffle(look, seed, true), 500)
          ranges.push([`${look.id} with seed ${seed}`, range(image)])
          images.push([`${look.id}--${seed}`, await thumbnail(image, 500)])
        }
        return { ranges, images }
      },
      { portrait, seeds: seeds.filter((seed) => (seed + Math.floor(seed / 40)) % portraits.length === index) },
    )
    for (const [key, image] of images) save(`looks/shuffle/${portrait}--${key}.webp`, image)
    const [name, lowest] = ranges.reduce((low, each) => (each[1] < low[1] ? each : low))
    console.log(`shuffle on ${portrait}: lowest tone range ${(lowest * 100).toFixed(1)}%, ${name}`)
    for (const [name, range] of ranges) expect.soft(range, name).toBeGreaterThanOrEqual(0.1)
  })
}
