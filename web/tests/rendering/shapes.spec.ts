import { expect, test } from '@playwright/test'
import { open } from './support'

test('shape matching draws lines with less pixel error than brightness matching, in every font', async ({ page }) => {
  await open(page)
  const results = await page.evaluate(async () => {
    const { engine, shapes } = window.studio
    const [cellWidth, cellHeight, columns, rows] = [64, 96, 24, 16]
    // White lines on black, level, upright and both diagonals, in separate quarters.
    const canvas = new OffscreenCanvas(cellWidth * columns, cellHeight * rows)
    const context = canvas.getContext('2d', { willReadFrequently: true })!
    context.strokeStyle = '#fff'
    context.lineWidth = cellWidth / 5
    const [w, h] = [canvas.width / 2, canvas.height / 2]
    for (let at = 40; at < h; at += 130) {
      context.strokeRect(20, at, w - 40, 0)
      context.strokeRect(w + 20 + at, 20, 0, h - 40)
    }
    for (let at = -h; at < w; at += 160) {
      context.save()
      context.beginPath()
      context.rect(0, h, w, h)
      context.clip()
      context.beginPath()
      context.moveTo(at, h + h)
      context.lineTo(at + h, h)
      context.stroke()
      context.restore()
      context.save()
      context.beginPath()
      context.rect(w, h, w, h)
      context.clip()
      context.beginPath()
      context.moveTo(w + at, h)
      context.lineTo(w + at + h, h + h)
      context.stroke()
      context.restore()
    }
    const picture = context.getImageData(0, 0, canvas.width, canvas.height)
    const zoned = engine.resample(picture, columns * shapes.zones, rows * shapes.zones).data
    const characters = [...' .\'-_:;|/\\+=*xX%#@']

    const measured = []
    for (const face of engine.fonts) {
      await engine.loadFont(face)
      const atlas = engine.drawAtlas(characters, cellHeight / cellWidth, face)
      const coverage = shapes.zoneCoverage(atlas)
      const match = shapes.shapeMatcher(coverage)
      const tones = characters.map((_, c) => coverage.subarray(c * 9, c * 9 + 9).reduce((a, b) => a + b, 0) / 9)
      const nearest = (tone: number) =>
        tones.reduce((best, each, c) => (Math.abs(each - tone) < Math.abs(tones[best]! - tone) ? c : best), 0)
      /** How far a character drawn in a cell is from the picture there, on average over its pixels. */
      const error = (c: number, column: number, row: number) => {
        let sum = 0
        for (let y = 0; y < cellHeight; y++) {
          for (let x = 0; x < cellWidth; x++) {
            const at = ((row * cellHeight + y) * canvas.width + column * cellWidth + x) * 4
            sum += Math.abs(picture.data[at]! - atlas.data[(c * cellHeight + y) * cellWidth + x]!)
          }
        }
        return sum / (cellWidth * cellHeight)
      }
      let byTone = 0
      let byShape = 0
      for (let row = 0; row < rows; row++) {
        for (let column = 0; column < columns; column++) {
          const strengths = Array.from({ length: 9 }, (_, z) => {
            const x = column * 3 + (z % 3)
            const y = row * 3 + Math.floor(z / 3)
            return zoned[(y * columns * 3 + x) * 4]! / 255
          })
          const tone = nearest((strengths.reduce((a, b) => a + b, 0) / 9) * Math.max(...tones))
          byTone += error(tone, column, row)
          byShape += error(match(strengths, tone), column, row)
        }
      }
      measured.push({ font: face.id, byTone: byTone / (columns * rows), byShape: byShape / (columns * rows) })
    }
    return measured
  })
  console.log(JSON.stringify(results))
  for (const { font, byTone, byShape } of results) expect.soft(byShape, font).toBeLessThan(byTone)
})
