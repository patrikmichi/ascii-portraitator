import { readFileSync } from 'node:fs'
import { beforeAll, expect, test } from 'vitest'
import { parseRecipe } from '../../../src/effects'
import { parseTextFont, textBox, textFonts } from '../../../src/engine'
import { raisedSize, reads } from '../../../src/editor/text/readable'
import { newText } from '../../../src/editor/text/texts'

let font: Awaited<ReturnType<typeof parseTextFont>>
beforeAll(async () => {
  const file = readFileSync(new URL(`../../../public/${textFonts[0]!.files[700]}`, import.meta.url))
  font = await parseTextFont(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength))
})

const look = (id: string) => parseRecipe({ version: 1, style: { id } })
const text = { ...newText(0.5, 0.5), content: 'Ada Lovelace' }

test('raises a small text to what the style needs, and leaves a large one', () => {
  // 22 of 168 columns across the em, the picture half as wide again as it is high.
  expect(raisedSize(look('ascii'), text, 1.5, false, font)).toBeCloseTo(0.197, 3)
  expect(raisedSize(look('ascii'), { ...text, size: 0.3 }, 1.5, false, font)).toBe(0.3)
  expect(raisedSize(look('poster-ink'), text, 1.5, false, font)).toBe(0.1)
  expect(reads(look('poster-ink'), text, 1.5, false)).toBe(true)
  expect(reads(look('ascii'), text, 1.5, false)).toBe(false)
})

test('raises a turned text only as far as it stays within the picture', () => {
  const near = { ...text, x: 0.7, rotation: 30 }
  const size = raisedSize(look('ascii'), near, 1.5, false, font)
  expect(size).toBeGreaterThan(near.size)
  expect(size).toBeLessThan(0.197)
  const { corners } = textBox({ ...near, size }, { width: 1500, height: 1000 }, font)
  for (const [x, y] of corners) {
    expect(x).toBeLessThanOrEqual(1500)
    expect(y).toBeGreaterThanOrEqual(0)
    expect(y).toBeLessThanOrEqual(1000)
  }
  // One that is outside already stays as it is.
  expect(raisedSize(look('ascii'), { ...text, x: 1.1 }, 1.5, false, font)).toBe(0.1)
})
