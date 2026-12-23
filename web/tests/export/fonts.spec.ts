import { expect, test } from '@playwright/test'
import { open, save } from '../rendering/support'

test.beforeEach(({ page }) => open(page))

const fontIds = ['dejavu', 'jetbrains', 'plex', 'departure'] as const

for (const font of fontIds) {
  test(`text and SVG hold the characters of the PNG, ${font}`, async ({ page, context }) => {
    const result = await page.evaluate(async (font) => {
      const { effects, engine, output, detectFaces, recipe, decode, png } = window.studio
      const renderer = engine.createRenderer(effects.registry)
      const image = await decode(await (await fetch('/tests/portraits/curls.jpg')).blob())
      const photo = { image, faces: await detectFaces(image, new AbortController().signal) }
      const looks = [
        { id: 'ascii' },
        { id: 'ascii', params: { set: 'detailed' } },
        { id: 'edge-ascii' },
        { id: 'word-fill' },
        { id: 'falling-code' },
        { id: 'typewriter', params: { strikes: 1 } },
      ]
      const wrong: string[] = []
      const svgs: { name: string; svg: string; drawn: string; columns: number; rows: number; width: number; height: number }[] = []
      for (const { id, params } of looks) {
        // Cells large enough that a system's heavier strokes for small text do not decide the comparison.
        const look = recipe(id, { font, params: { columns: 80, ...params }, adjust: { auto: true } })
        const { image: drawn, cells } = await renderer.render(photo, look, { size: 1400 })
        const name = `${id}${params && 'set' in params ? '-detailed' : ''}`
        const expected = Array.from({ length: cells.rows }, (_, row) =>
          Array.from({ length: cells.columns }, (_, column) => {
            const cell = row * cells.columns + column
            return cells.coverage[cell] ? cells.glyphs[cells.index[cell]!]! : ' '
          }).join(''),
        )
        const text = output.toText(await renderer.cells(photo, look), id as 'ascii')
        if (text !== `${expected.join('\n')}\n`) wrong.push(`${name} text`)
        const { svg } = await output.toSvg(renderer, photo, look, { size: 1400 })
        const written = expected.map((line) => [...line].map(() => ' '))
        for (const element of new DOMParser().parseFromString(svg, 'image/svg+xml').querySelectorAll('g[clip-path] > text:not([filter])')) {
          const column = Math.round((Number(element.getAttribute('x')) / drawn.width) * cells.columns - 0.5)
          const row = Math.floor((Number(element.getAttribute('y')) / drawn.height) * cells.rows)
          // Word fill repeats a heavy letter a little to each side of itself.
          written[row]![column] = element.textContent!
        }
        if (written.some((line, row) => line.join('') !== expected[row])) wrong.push(`${name} SVG`)
        svgs.push({ name, svg, drawn: await png(drawn), columns: cells.columns, rows: cells.rows, width: drawn.width, height: drawn.height })
      }
      return { wrong, svgs }
    }, font)
    expect(result.wrong).toEqual([])

    for (const { name, svg, drawn, columns, rows, width, height } of result.svgs) {
      const viewer = await context.newPage()
      await viewer.setViewportSize({ width, height })
      await viewer.setContent(`<style>html,body{margin:0}svg{display:block}</style>${svg}`)
      await viewer.evaluate(() => document.fonts.ready)
      const shot = (await viewer.screenshot()).toString('base64')
      await viewer.close()
      const difference = await page.evaluate(
        async ({ shot, drawn, columns, rows }) => {
          const { load, cellColors, compare } = window.studio
          return compare(cellColors(await load(shot), columns, rows), cellColors(await load(drawn), columns, rows), 16)
        },
        { shot, drawn, columns, rows },
      )
      save(`fonts/${font}-${name}.png`, drawn)
      save(`fonts/${font}-${name}-svg.png`, shot)
      console.log(`svg ${font} ${name}: ${JSON.stringify(difference)}`)
      expect.soft(difference.mean, name).toBeLessThanOrEqual(8)
      expect.soft(difference.beyond, name).toBeLessThanOrEqual(0.12)
    }
  })
}

test('each font redraws the same photo, and shapes stay on the first one', async ({ page }) => {
  const result = await page.evaluate(async (fonts) => {
    const { effects, engine, output, recipe, compare, portrait } = window.studio
    const renderer = engine.createRenderer(effects.registry)
    const photo = portrait()
    const images: ImageData[] = []
    for (const font of fonts) images.push((await renderer.render(photo, recipe('ascii', { font }), { size: 700 })).image)
    const same = images.flatMap((image, i) => images.slice(i + 1).map((other) => compare(image, other).differing)).filter((n) => !n)
    const families: string[] = []
    for (const style of ['half-block', 'full-block', 'braille']) {
      const { svg } = await output.toSvg(renderer, photo, recipe(style, { font: 'plex' }), { size: 500 })
      families.push(/font-family:'([^']+)'/.exec(svg)![1]!)
    }
    const missing = await renderer.cells(photo, recipe('ascii', { font: 'plex', params: { custom: ' λ' } })).then(
      () => 'drawn',
      (error: Error) => error.message,
    )
    return { same: same.length, families, missing }
  }, fontIds)
  expect(result).toEqual({
    same: 0,
    families: Array(3).fill('Portraitator Mono'),
    missing: 'style.params: the font has no character "λ"',
  })
})

test('ASCII takes upright characters for upright lines and level ones for level lines, in every font', async ({ page }) => {
  const shares = await page.evaluate(async (fonts) => {
    const { effects, engine, recipe } = window.studio
    const renderer = engine.createRenderer(effects.registry)
    // Lines down or across the middle of every cell of 20 × 30 pixels.
    const lines = (upright: boolean) => {
      const image = new ImageData(480, 600)
      for (let i = 0; i < image.width * image.height; i++) {
        const at = upright ? (i % image.width) % 20 : Math.floor(i / image.width) % 30
        const [from, to] = upright ? [6, 14] : [11, 19]
        const value = at >= from && at < to ? 255 : 0
        image.data.set([value, value, value, 255], i * 4)
      }
      return image
    }
    const shares: Record<string, number[]> = {}
    for (const font of fonts) {
      const look = recipe('ascii', { font, params: { columns: 24, custom: '-|' } })
      shares[font] = []
      for (const [upright, expected] of [
        [true, '|'],
        [false, '-'],
      ] as const) {
        const { glyphs, index } = await renderer.cells({ image: lines(upright) }, look)
        shares[font].push(index.filter((each) => glyphs[each] === expected).length / index.length)
      }
    }
    return shares
  }, fontIds)
  console.log(`shape matching through the renderer: ${JSON.stringify(shares)}`)
  for (const [font, [upright, level]] of Object.entries(shares)) {
    expect.soft(upright, `${font} upright`).toBeGreaterThan(0.95)
    expect.soft(level, `${font} level`).toBeGreaterThan(0.95)
  }
})
