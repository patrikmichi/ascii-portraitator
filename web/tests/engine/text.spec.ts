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

/** White letters across the head and past it. */
const written = { content: 'WWWWWWWWWW', size: 0.16, y: 0.12, color: '#FFFFFF', into: true }
/** Solid cells of the photo's own colors. */
const cells = { style: { id: 'tone', params: { mark: 'block', columns: 64 } }, color: { mode: 'photo', background: '#000000' } }

test('a text in the photo is drawn by the styles, also past the subject, and nothing changes away from it', async ({ page }) => {
  const result = await page.evaluate(
    async ({ written, cells }) => {
      const { engine, registry, recipe, compare, portrait } = window.harness
      const renderer = engine.createRenderer(registry)
      const photo = portrait()
      const draw = async (changes: object) => (await renderer.render(photo, recipe({ ...cells, ...changes }), { size: 700 })).image
      /** Pixels in the top fifth, where the portrait has no subject, that are opaque and white. */
      const lit = ({ data, width }: ImageData) => {
        let found = 0
        for (let i = 0; i < width * 140 * 4; i += 4) if (data[i]! > 200 && data[i + 1]! > 200 && data[i + 3]! > 200) found++
        return found
      }
      const counts: number[] = []
      for (const backdrop of ['color', 'transparent']) {
        for (const texts of [[], [written]]) counts.push(lit(await draw({ backdrop, texts })))
      }
      const plain = await draw({})
      const low = await draw({ texts: [written] })
      const half = plain.width * Math.floor(plain.height / 2) * 4
      const rest = ({ data }: ImageData) => ({ width: plain.width, height: plain.height - Math.floor(plain.height / 2), data: data.subarray(half) })
      return { counts, below: compare(rest(plain), rest(low)).differing }
    },
    { written, cells },
  )
  const [color, colorWritten, clear, clearWritten] = result.counts
  expect(colorWritten! - color!).toBeGreaterThan(2000)
  expect(clearWritten! - clear!).toBeGreaterThan(2000)
  expect(result.below).toBe(0)
})

test('background layers leave the letters of a text in the photo to the subject', async ({ page }) => {
  const result = await page.evaluate(async (written) => {
    const { engine, registry, recipe, portrait } = window.harness
    const renderer = engine.createRenderer(registry)
    const solid = (color: string) => ({
      style: { id: 'tone', params: { mark: 'block', columns: 64 } },
      color: { background: color, ink: color },
    })
    const look = (texts: object[]) => recipe({ ...solid('#FF0000'), layers: [{ ...solid('#0000FF'), area: 'background' }], texts })
    const found: { red: number; empty: number }[] = []
    for (const texts of [[], [written]]) {
      const { data, width } = (await renderer.render(portrait(), look(texts), { size: 700 })).image
      let red = 0
      for (let i = 0; i < width * 140 * 4; i += 4) if (data[i]! > 200 && data[i + 2]! < 50) red++
      const grid = await renderer.cells(portrait(), look(texts), 1)
      let empty = 0
      for (let cell = 0; cell < grid.columns * 12; cell++) if (!grid.coverage[cell]) empty++
      found.push({ red, empty })
    }
    return found
  }, written)
  expect(result[1]!.red - result[0]!.red).toBeGreaterThan(2000)
  expect(result[1]!.empty - result[0]!.empty).toBeGreaterThan(10)
})

test('a text in the photo is drawn alike in tiles and in one piece, over face detail and with every blend', async ({ page }) => {
  const result = await page.evaluate(
    async ({ written, cells }) => {
      const { engine, registry, recipe, compare, portrait } = window.harness
      const renderer = engine.createRenderer(registry)
      const face = { box: { x: 180, y: 180, width: 240, height: 280 }, eyes: [{ x: 250, y: 278 }, { x: 354, y: 278 }], mouth: { x: 300, y: 398 }, score: 1 }
      const photo = { ...portrait(), faces: [face as never] }
      const plain = { ...cells, faceDetail: 1, adjust: { lift: 0.2 } }
      const bare = (await renderer.render(photo, recipe(plain), { size: 1400 })).image
      const results: number[][] = []
      for (const blend of engine.blends) {
        const look = recipe({ ...plain, texts: [{ ...written, y: 0.5, blend, color: '#40C0FF', opacity: 0.9, rotation: -15 }] })
        const whole = (await renderer.render(photo, look, { size: 1400, tileSize: 2048 })).image
        const tiled = (await renderer.render(photo, look, { size: 1400, tileSize: 256 })).image
        results.push([compare(whole, tiled).differing, compare(whole, bare).differing > 1000 ? 1 : 0])
      }
      return results
    },
    { written, cells },
  )
  expect(result).toEqual(Array(7).fill([0, 1]))
})

test('drawings for the screen that overlap keep one picture, and draw from none that was let go', async ({ page }) => {
  const result = await page.evaluate(async (title) => {
    const { engine, registry, recipe, compare, portrait } = window.harness
    const renderer = engine.createRenderer(registry)
    const photo = portrait()
    const look = (post: string, y = 0.3) => recipe({ post: [{ id: post }], texts: [{ ...title, y }] })
    const size = { size: 500 }
    await renderer.renderBitmap(photo, look('grain'), size)
    const gl = renderer.context
    let held = 0
    const [create, remove] = [gl.createFramebuffer.bind(gl), gl.deleteFramebuffer.bind(gl)]
    gl.createFramebuffer = () => (held++, create())
    gl.deleteFramebuffer = (buffer) => (held--, remove(buffer))
    // The second asks for the picture that is let go while the first is drawn.
    await Promise.all([renderer.renderBitmap(photo, look('spread'), size), renderer.renderBitmap(photo, look('grain', 0.6), size)])
    await Promise.all([renderer.renderBitmap(photo, look('haze'), size), renderer.renderBitmap(photo, look('clear'), size)])
    // One picture stays kept, as before these.
    const kept = held
    const shown = await renderer.renderBitmap(photo, look('grain', 0.6), size)
    const context = new OffscreenCanvas(shown.width, shown.height).getContext('2d')!
    context.drawImage(shown, 0, 0)
    const { image } = await renderer.render(photo, look('grain', 0.6), size)
    return { kept, differing: compare(context.getImageData(0, 0, shown.width, shown.height), image).average }
  }, title)
  expect(result).toEqual({ kept: 0, differing: 0 })
})

test('a context that is lost again and again fails a drawing over a kept picture', async ({ page }) => {
  const result = await page.evaluate(async (title) => {
    const { engine, registry, recipe, portrait } = window.harness
    const renderer = engine.createRenderer(registry)
    const transfer = OffscreenCanvas.prototype.transferToImageBitmap
    let attempts = 0
    OffscreenCanvas.prototype.transferToImageBitmap = function () {
      // Past a few attempts the context is left alone, so that a renderer without a limit ends too.
      if (++attempts < 6) this.getContext('webgl2')!.getExtension('WEBGL_lose_context')!.loseContext()
      return transfer.call(this)
    }
    try {
      const failed = await renderer.renderBitmap(portrait(), recipe({ texts: [title] }), { size: 300 }).then(
        () => false,
        () => true,
      )
      return { failed, attempts }
    } finally {
      OffscreenCanvas.prototype.transferToImageBitmap = transfer
    }
  }, title)
  expect(result).toEqual({ failed: true, attempts: 2 })
})

test('texts that leave no mark keep no picture for the screen', async ({ page }) => {
  const held = await page.evaluate(async (title) => {
    const { engine, registry, recipe, portrait } = window.harness
    const renderer = engine.createRenderer(registry)
    const gl = renderer.context
    let held = 0
    const [create, remove] = [gl.createFramebuffer.bind(gl), gl.deleteFramebuffer.bind(gl)]
    gl.createFramebuffer = () => (held++, create())
    gl.deleteFramebuffer = (buffer) => (held--, remove(buffer))
    const texts = [{ content: ' ' }, { ...title, hidden: true }, { ...title, opacity: 0 }]
    await renderer.renderBitmap(portrait(), recipe({ texts }), { size: 300 })
    return held
  }, title)
  expect(held).toBe(0)
})

test('letters are all drawn where the pen runs backward', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { engine, registry, recipe, portrait } = window.harness
    const renderer = engine.createRenderer(registry)
    const content = `${"'".repeat(50)}Hello`
    const text = { content, font: 'caveat', weight: 400, size: 0.08, letterSpacing: -0.2, y: 0.1, color: '#00FF00' } as const
    const look = recipe({ texts: [text] })
    const { image } = await renderer.render(portrait(), look, { size: 1400 })
    const { box, path } = engine.layoutText(look.texts![0]!, image, await engine.loadTextFont('caveat', 400))
    const across = path.match(/-?[\d.]+/g)!.map(Number).filter((_, i) => i % 2 === 0)
    let [left, right] = [image.width, 0]
    for (let at = 0; at < image.data.length; at += 4) {
      if (image.data[at + 1]! < 200 || image.data[at]! > 60 || image.data[at + 2]! > 60) continue
      const x = (at / 4) % image.width
      ;[left, right] = [Math.min(left, x), Math.max(right, x + 1)]
    }
    return { left: left - (box.x + Math.min(...across)), right: right - (box.x + Math.max(...across)) }
  })
  expect(Math.abs(result.left)).toBeLessThan(4)
  expect(Math.abs(result.right)).toBeLessThan(4)
})

test('a picture for the screen larger than a texture is drawn in tiles, with a text over it', async ({ page }) => {
  const result = await page.evaluate(async (title) => {
    const { engine, registry, recipe, compare, portrait } = window.harness
    const gl = WebGL2RenderingContext.prototype
    const [parameter, texture] = [gl.getParameter, gl.texImage2D]
    let largest = 0
    gl.getParameter = function (name: number) {
      return name === this.MAX_TEXTURE_SIZE ? 1024 : parameter.call(this, name)
    }
    gl.texImage2D = function (this: WebGL2RenderingContext, ...given: unknown[]) {
      largest = Math.max(largest, given[3] as number, given[4] as number)
      return (texture as (...all: unknown[]) => void).apply(this, given)
    } as typeof texture
    try {
      const renderer = engine.createRenderer(registry)
      const look = recipe({ texts: [title] })
      const shown = await renderer.renderBitmap(portrait(), look, { size: 1500 })
      const context = new OffscreenCanvas(shown.width, shown.height).getContext('2d')!
      context.drawImage(shown, 0, 0)
      const { image } = await renderer.render(portrait(), look, { size: 1500 })
      return { fits: largest <= 1024, differing: compare(context.getImageData(0, 0, shown.width, shown.height), image).average }
    } finally {
      ;[gl.getParameter, gl.texImage2D] = [parameter, texture]
    }
  }, title)
  expect(result).toEqual({ fits: true, differing: 0 })
})
