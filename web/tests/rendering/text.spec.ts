/** A text under the effects on a transparent picture, where the mask and the letters end it. */
import { expect, test } from '@playwright/test'
import { open } from './support'

test.beforeEach(({ page }) => open(page))

const title = { content: 'IIIIIIIIIIII', font: 'bebas', size: 0.05, y: 0.07, color: '#00FF00', effects: true }

/** Every post effect that moves what is in the picture and is clipped like the rest of it. */
const moving = [
  { id: 'wave', params: { amount: 0.03 } },
  { id: 'fluted-glass', params: { amount: 1, width: 0.06 } },
  { id: 'glitch', params: { amount: 0.06, density: 1 } },
  { id: 'vhs', params: { amount: 1 } },
  { id: 'chromatic-aberration', params: { amount: 0.02 } },
  { id: 'lens-distortion', params: { amount: -0.6 } },
  { id: 'pixelate', params: { block: 0.02 } },
  { id: 'zoom-blur', params: { amount: 0.12 } },
  { id: 'tilt-blur', params: { amount: 0.02 } },
]

for (const step of moving) {
  test(`a thin title keeps its ink on a transparent picture under ${step.id}`, async ({ page }) => {
    const result = await page.evaluate(
      async ({ step, title }) => {
        const { effects, engine, portrait, recipe, compare } = window.studio
        const renderer = engine.createRenderer(effects.registry)
        const drawn = async (backdrop: string, texts: object[], post: object[], tileSize = 2048) => {
          const look = recipe('ascii', { backdrop, texts, post })
          return (await renderer.render(portrait(), look, { size: 800, tileSize })).image
        }
        const opaque = await drawn('palette', [title], [step])
        const clear = await drawn('transparent', [title], [step])
        const bare = await drawn('transparent', [], [step])
        const tiled = await drawn('transparent', [title], [step], 256)
        // How much light the title adds to the backdrop, which the effect may itself have changed.
        // Light, not its color, which video tape smears otherwise over a clear picture.
        const ground = await drawn('palette', [], [step])
        const light = (data: Uint8ClampedArray, at: number) => 0.2126 * data[at]! + 0.7152 * data[at + 1]! + 0.0722 * data[at + 2]!
        const top = opaque.width * Math.round(opaque.height * 0.16)
        let [onOpaque, onClear] = [0, 0]
        for (let at = 0; at < top * 4; at += 4) {
          const under = light(ground.data, at)
          onOpaque += Math.max(0, light(opaque.data, at) - under) / 255
          // What the title adds where the transparent picture is laid over the same backdrop.
          const laid = (image: ImageData) => (image.data[at + 3]! / 255) * (light(image.data, at) - under)
          onClear += Math.max(0, laid(clear) - laid(bare)) / 255
        }
        /** The alpha below the title, where the portrait is. */
        const below = (image: ImageData) => image.data.filter((_, i) => i % 4 === 3 && i / 4 > image.width * image.height * 0.3)
        const [edge, without] = [below(clear), below(bare)]
        renderer.dispose()
        return {
          ink: onClear / onOpaque,
          marks: onOpaque,
          edge: edge.reduce((most, alpha, i) => Math.max(most, Math.abs(alpha - without[i]!)), 0),
          tiles: compare(clear, tiled).differing,
        }
      },
      { step, title },
    )
    expect(result.marks).toBeGreaterThan(200)
    // Faint alpha loses a little to eight bits.
    expect(result.ink).toBeGreaterThan(0.9)
    expect(result.ink).toBeLessThan(1.1)
    expect(result.edge).toBe(0)
    expect(result.tiles).toBe(0)
  })
}

test('only a text under a moving effect on a transparent picture costs passes', async ({ page }) => {
  const result = await page.evaluate(async (title) => {
    const { effects, engine, portrait, recipe } = window.studio
    const renderer = engine.createRenderer(effects.registry)
    const gl = renderer.context
    let draws = 0
    const draw = gl.drawArrays.bind(gl)
    gl.drawArrays = (...given) => (draws++, draw(...given))
    const passes = async (backdrop: string, post: string, texts: object[]) => {
      draws = 0
      await renderer.render(portrait(), recipe('ascii', { backdrop, texts, post: [{ id: post }] }), { size: 400 })
      return draws
    }
    const hidden = [{ ...title, hidden: true }]
    const moved = async (backdrop: string, texts: object[]) =>
      (await passes(backdrop, 'wave', texts)) - (await passes(backdrop, 'vignette', texts))
    const found = {
      none: await moved('transparent', []),
      hidden: await moved('transparent', hidden),
      over: await moved('transparent', [{ ...title, effects: false }]),
      opaque: await moved('palette', [title]),
      under: await moved('transparent', [title]),
    }
    renderer.dispose()
    return found
  }, title)
  // The letters' coverage is drawn, moved by the wave and copied to where the picture is clipped.
  expect(result).toEqual({ none: 0, hidden: 0, over: 0, opaque: 0, under: 3 })
})

/** A half-opaque title over a photo whose mask is three quarters everywhere covers seven eighths. */
const halves = { content: 'MMMM', font: 'bebas', size: 0.3, y: 0.5, color: '#00FF00', opacity: 0.5 }

for (const [name, changes, post] of [
  ['under an effect that moves nothing', { effects: true }, 'vignette'],
  ['under an effect that moves the picture', { effects: true }, 'wave'],
] as const) {
  test(`a half-opaque title over a half-opaque edge keeps its alpha ${name}`, async ({ page }) => {
    const result = await page.evaluate(
      async ({ text, post }) => {
        const { effects, engine, portrait, recipe } = window.studio
        const renderer = engine.createRenderer(effects.registry)
        const given = portrait()
        const photo = { ...given, mask: { ...given.mask, data: new Uint8Array(given.mask.data.length).fill(192) } }
        const drawn = async (steps: object[]) => {
          const look = recipe('full-block', { backdrop: 'transparent', texts: [text], post: steps })
          return (await renderer.render(photo, look, { size: 600 })).image
        }
        const [plain, under] = [await drawn([]), await drawn([{ id: post, params: { amount: 0 } }])]
        renderer.dispose()
        let [apart, most] = [0, 0]
        for (let i = 3; i < plain.data.length; i += 4) {
          apart = Math.max(apart, Math.abs(plain.data[i]! - under.data[i]!))
          most = Math.max(most, under.data[i]!)
        }
        return { apart, most }
      },
      { text: { ...halves, ...changes }, post },
    )
    expect(result.apart).toBeLessThanOrEqual(1)
    expect(result.most).toBeGreaterThanOrEqual(221)
  })
}

test('half-opaque lettering in the photo over a half-opaque edge covers both, in the PNG and the SVG', async ({ page }) => {
  const result = await page.evaluate(
    async (text) => {
      const { rasterized } = await import('/tests/export/layers.ts' as string)
      const { effects, engine, output, portrait, recipe } = window.studio
      const renderer = engine.createRenderer(effects.registry)
      const given = portrait()
      const photo = { ...given, mask: { ...given.mask, data: new Uint8Array(given.mask.data.length).fill(192) } }
      const look = recipe('full-block', { backdrop: 'transparent', texts: [{ ...text, into: true }] })
      const { image } = await renderer.render(photo, look, { size: 600 })
      const { svg } = await output.toSvg(renderer, photo, look, { size: 600 })
      const drawn = (await rasterized(svg, image.width, image.height)) as ImageData
      renderer.dispose()
      const most = (data: Uint8ClampedArray) => data.reduce((max, value, i) => (i % 4 === 3 && value > max ? value : max), 0)
      return { png: most(image.data), svg: most(drawn.data) }
    },
    halves,
  )
  expect(Math.abs(result.png - 223)).toBeLessThanOrEqual(2)
  expect(Math.abs(result.svg - 223)).toBeLessThanOrEqual(2)
})

test('a title past the effects stays sharp when the last effect is drawn smaller', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { effects, engine, portrait, recipe } = window.studio
    const title = { content: 'MMMM', font: 'bebas', size: 0.2, y: 0.3, color: '#00FF00' }
    const under = { ...title, y: 0.7, color: '#FF00FF', effects: true }
    const look = recipe('ascii', {
      texts: [title, under],
      post: [{ id: 'pixel-sort', params: { length: 0.18, lines: 1 } }],
    })
    /** Pixels of the title's own color, in a picture drawn with textures of at most `largest`. */
    const solid = async (largest: number, drawn = look) => {
      const gl = WebGL2RenderingContext.prototype
      const parameter = gl.getParameter
      gl.getParameter = function (name: number) {
        return name === this.MAX_TEXTURE_SIZE ? largest : parameter.call(this, name)
      }
      try {
        const renderer = engine.createRenderer(effects.registry)
        const { image } = await renderer.render(portrait(), drawn, { size: 1500 })
        renderer.dispose()
        const found: number[] = []
        for (let i = 0; i < image.data.length; i += 4) {
          if (image.data[i] === 0 && image.data[i + 1] === 255 && image.data[i + 2] === 0) found.push(i)
        }
        return { found, image }
      } finally {
        gl.getParameter = parameter
      }
    }
    const [whole, small] = [await solid(8192), await solid(512)]
    const alone = await solid(512, recipe('ascii', { texts: [title], post: look.post }))
    const kept = new Set(small.found)
    return {
      solid: whole.found.length,
      lost: whole.found.filter((i) => !kept.has(i)).length,
      // A title under the effects is drawn with them, at the smaller size.
      under: small.image.data.some((value, i) => value !== alone.image.data[i]),
    }
  })
  expect(result.solid).toBeGreaterThan(5000)
  expect(result.lost).toBe(0)
  expect(result.under).toBe(true)
})
