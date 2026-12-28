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

/** A red title with a blue outline across the head. */
const title = { content: 'Příliš žluťoučký kůň', size: 0.09, y: 0.3, color: '#FF0000', outline: { width: 0.06, color: '#0000FF' } }

test('a text that leaves no mark leaves the pixels as they were', async ({ page }) => {
  const result = await page.evaluate(async (title) => {
    const { engine, registry, recipe, compare, portrait } = window.harness
    const renderer = engine.createRenderer(registry)
    const plain = (await renderer.render(portrait(), recipe({}), { size: 700 })).image
    const unseen = [{ content: '' }, { ...title, hidden: true }, { ...title, opacity: 0 }, { ...title, x: -1, y: 2 }]
    const results: number[] = []
    for (const text of unseen) {
      const { image } = await renderer.render(portrait(), recipe({ texts: [text] }), { size: 700 })
      results.push(compare(plain, image).differing)
    }
    return results
  }, title)
  expect(result).toEqual([0, 0, 0, 0])
})

test('a text is drawn inside its box, and alike in tiles and in one piece', async ({ page }) => {
  const result = await page.evaluate(async (title) => {
    const { engine, registry, recipe, compare, portrait } = window.harness
    const renderer = engine.createRenderer(registry)
    const turned = { ...title, rotation: 20, blend: 'screen', opacity: 0.8 }
    const look = recipe({ texts: [turned, { ...title, content: 'two\nlines', y: 0.8, effects: true }] })
    const plain = (await renderer.render(portrait(), recipe({}), { size: 1400 })).image
    const whole = (await renderer.render(portrait(), look, { size: 1400, tileSize: 2048 })).image
    const tiled = (await renderer.render(portrait(), look, { size: 1400, tileSize: 256 })).image
    const font = await engine.loadTextFont('inter', 700)
    const boxes = look.texts!.map((text) => engine.layoutText(text, whole, font).box)
    let changed = 0
    let outside = 0
    for (let i = 0; i < whole.data.length; i += 4) {
      if ([0, 1, 2].every((c) => whole.data[i + c] === plain.data[i + c])) continue
      changed++
      const [x, y] = [(i / 4) % whole.width, Math.floor(i / 4 / whole.width)]
      const held = boxes.some((box) => {
        const turn = (-box.rotation * Math.PI) / 180
        const [dx, dy] = [x - box.x, y - box.y]
        const slack = 40
        return (
          Math.abs(dx * Math.cos(turn) - dy * Math.sin(turn)) < box.width / 2 + slack &&
          Math.abs(dx * Math.sin(turn) + dy * Math.cos(turn)) < box.height / 2 + slack
        )
      })
      if (!held) outside++
    }
    let max = 0; let big = 0; for (let i = 0; i < whole.data.length; i++) { const d = Math.abs(whole.data[i]! - tiled.data[i]!); if (d > max) max = d; if (d > 2) big++ } return { changed, outside, tiles: compare(tiled, whole).differing, max, big }
  }, title)
  expect(result.changed).toBeGreaterThan(5000)
  expect(result.outside).toBe(0)
  expect([result.tiles, result.max, result.big]).toEqual([0, 0, 0])
})

test('a text is under the post effects only when it says so', async ({ page }) => {
  const result = await page.evaluate(async (title) => {
    const { engine, registry, recipe, portrait } = window.harness
    const renderer = engine.createRenderer(registry)
    const opaque: number[] = []
    for (const effects of [false, true]) {
      // The effect leaves nothing of what it takes.
      const look = recipe({ post: [{ id: 'clear' }], texts: [{ ...title, effects }] })
      const { data } = (await renderer.render(portrait(), look, { size: 700 })).image
      opaque.push(data.filter((value, i) => i % 4 === 3 && value === 255).length)
    }
    return opaque
  }, title)
  expect(result[0]).toBeGreaterThan(2000)
  expect(result[1]).toBe(0)
})

test('a transparent picture reaches as far as its texts, under the effects too', async ({ page }) => {
  const result = await page.evaluate(async (title) => {
    const { engine, registry, recipe, portrait } = window.harness
    const renderer = engine.createRenderer(registry)
    const corner = { ...title, content: 'IIII', x: 0.15, y: 0.08 }
    const opaque: number[] = []
    for (const changes of [{}, { post: [{ id: 'grain' }] }]) {
      for (const effects of [false, true]) {
        const look = recipe({ ...changes, backdrop: 'transparent', texts: [{ ...corner, effects }] })
        const { data, width } = (await renderer.render(portrait(), look, { size: 700 })).image
        let found = 0
        for (let y = 0; y < 100; y++) for (let x = 0; x < 160; x++) if (data[(y * width + x) * 4 + 3] === 255) found++
        opaque.push(found)
      }
    }
    return opaque
  }, title)
  for (const found of result) expect(found).toBeGreaterThan(300)
})

test('an outline takes nothing from thin letters', async ({ page }) => {
  const result = await page.evaluate(async (title) => {
    const { engine, registry, recipe, portrait } = window.harness
    const renderer = engine.createRenderer(registry)
    const written = { ...title, font: 'caveat', weight: 400 }
    const reds: number[] = []
    for (const outline of [undefined, { width: 0.1, color: '#0000FF' }]) {
      const { data } = (await renderer.render(portrait(), recipe({ texts: [{ ...written, outline }] }), { size: 700 })).image
      let red = 0
      for (let i = 0; i < data.length; i += 4) if (data[i]! > 250 && data[i + 1]! < 5 && data[i + 2]! < 5) red++
      reds.push(red)
    }
    return reds
  }, title)
  expect(result[0]).toBeGreaterThan(500)
  expect(result[1]).toBeGreaterThanOrEqual(result[0]!)
})

test('the screen shows what a file holds, while texts that are laid last are moved', async ({ page }) => {
  const result = await page.evaluate(async (title) => {
    const { engine, registry, recipe, compare, portrait } = window.harness
    const renderer = engine.createRenderer(registry)
    const photo = portrait()
    const read = (picture: ImageBitmap) => {
      const context = new OffscreenCanvas(picture.width, picture.height).getContext('2d', { willReadFrequently: true })!
      context.drawImage(picture, 0, 0)
      return context.getImageData(0, 0, picture.width, picture.height)
    }
    const under = { ...title, content: 'under', y: 0.8, effects: true }
    const results: number[] = []
    // The last one changes what is under the text, so the picture is drawn anew.
    for (const [y, post] of [[0.3, 'grain'], [0.4, 'grain'], [0.5, 'grain'], [0.5, 'spread']] as const) {
      const look = recipe({ post: [{ id: post }], texts: [under, { ...title, y, blend: 'multiply', opacity: 0.7 }] })
      const shown = read(await renderer.renderBitmap(photo, look, { size: 700 }))
      results.push(compare(shown, (await renderer.render(photo, look, { size: 700 })).image).average)
    }
    return results
  }, title)
  // The canvas holds its pixels premultiplied, which an opaque picture is unchanged by.
  expect(result).toEqual([0, 0, 0, 0])
})

test('a letter the font lacks refuses the drawing by the first words of the text', async ({ page }) => {
  const message = await page.evaluate(async () => {
    const { engine, registry, recipe, portrait } = window.harness
    const renderer = engine.createRenderer(registry)
    const look = recipe({ texts: [{ content: 'Nine lives of a cat 漢', font: 'bebas' }] })
    return renderer.render(portrait(), look, { size: 300 }).then(
      () => '',
      (error: Error) => error.message,
    )
  })
  expect(message).toBe('text "Nine lives of a cat 漢": the Bebas Neue (capitals) font cannot draw "漢"')
})
