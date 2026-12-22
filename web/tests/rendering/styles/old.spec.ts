import { test } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { matches, open, save } from '../support'
import { paletteNames, ported, references, size } from './ported'

// The stored references of these styles are what the old renderer draws.
const skill = new URL('../../../../plugins/ascii-portraitator/skills/ascii-portraitator/', import.meta.url)
const renderer = readFileSync(new URL('scripts/renderer.js', skill), 'utf8')
const palettes = JSON.parse(readFileSync(new URL('palettes.yaml', skill), 'utf8')) as object

for (const palette of paletteNames) {
  test(`the old renderer gives the stored references, ${palette}`, async ({ page }) => {
    await open(page)
    await page.addScriptTag({ content: renderer })
    // The old renderer asks for a system font: give it the bundled one under that name.
    await page.evaluate(async (palettes) => {
      const face = new FontFace('Menlo', 'url(/fonts/DejaVuSansMono-Bold.ttf)', { weight: '700' })
      document.fonts.add(await face.load())
      const old = (globalThis as unknown as { PortraitRenderer: { configure(registry: object): void } }).PortraitRenderer
      old.configure(palettes)
    }, palettes)

    for (const id of ported) {
      const drawn = await page.evaluate(
        async ({ id, palette, size }) => {
          const { effects, portrait, recipe, cellColors, png } = window.studio
          const old = (
            globalThis as unknown as {
              PortraitRenderer: { render(pixels: ImageData, canvas: HTMLCanvasElement, options: object): void }
            }
          ).PortraitRenderer
          const { image, mask } = portrait()
          const pixels = new ImageData(new Uint8ClampedArray(image.data), image.width, image.height)
          for (let i = 0; i < mask.data.length; i++) pixels.data[i * 4 + 3] = mask.data[i]!
          const canvas = document.createElement('canvas')
          const crop = { x: 0, y: 0, width: image.width, height: image.height }
          old.render(pixels, canvas, { style: id, size, preset: palette, matte: 'alpha', crop })
          const full = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height)
          const { style } = recipe(id)
          const grid = effects.registry.styles
            .find((each) => each.id === style.id)!
            .grid(style.params, image.height / image.width)
          return { cells: await png(cellColors(full, grid.columns, grid.rows)), full: await png(full) }
        },
        { id, palette, size },
      )
      save(`old/${palette}-${id}.png`, drawn.full)
      // The old renderer draws with the system's canvas, which differs from one system to another.
      await matches(page, references, `${palette}-${id}`, drawn.cells, { mean: 8 })
    }
  })
}
