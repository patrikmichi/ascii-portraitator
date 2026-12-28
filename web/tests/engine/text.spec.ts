import { expect, test } from '@playwright/test'
import type {} from '../fixtures/harness'

test.beforeEach(async ({ page, baseURL }) => {
  await page.goto(baseURL!)
  await page.waitForFunction(() => window.harness !== undefined)
})

test('the letters are kerned as the browser kerns them', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { engine } = window.harness
    const context = new OffscreenCanvas(1, 1).getContext('2d')!
    const size = 1000
    const off: string[] = []
    let kerned = 0
    for (const { id, files } of engine.textFonts) {
      for (const [weight, file] of Object.entries(files)) {
        const family = `kerning ${id} ${weight}`
        document.fonts.add(await new FontFace(family, `url(/${file})`).load())
        const font = await engine.loadTextFont(id, Number(weight) as 400 | 700)
        context.font = `${size}px "${family}"`
        // Not "LT": Caveat's contextual alternates, which a text does without, change that T in a browser.
        for (const pair of ['AV', 'To', 'Ťa', 'Te', 'nn']) {
          const [left, right] = [...pair].map((each) => font.charToGlyph(each))
          const kerning = (font.getKerningValue(left!, right!) * size) / font.unitsPerEm
          context.fontKerning = 'none'
          const apart = context.measureText(pair).width
          context.fontKerning = 'normal'
          const browser = context.measureText(pair).width - apart
          if (kerning) kerned++
          if (Math.abs(kerning - browser) > 1) off.push(`${id} ${weight} ${pair}: ${kerning} against ${browser}`)
        }
      }
    }
    return { off, kerned }
  })
  expect(result.off).toEqual([])
  expect(result.kerned).toBeGreaterThan(20)
})
