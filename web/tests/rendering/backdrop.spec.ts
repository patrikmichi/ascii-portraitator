import { expect, test } from '@playwright/test'
import { open } from './support'

test.beforeEach(({ page }) => open(page))

test('a color, a gradient and a picture lie where no mark does', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { effects, engine, portrait, recipe } = window.studio
    const renderer = engine.createRenderer(effects.registry)
    const { image, mask } = portrait()
    // A subject in the left half of the mask only, so that the rest is backdrop.
    for (let i = 0; i < mask.data.length; i++) if (i % image.width >= image.width / 2) mask.data[i] = 0
    const photo = { image, mask }
    // Red above green, twice as wide as tall.
    const picture = new ImageData(200, 100)
    for (let i = 0; i < 200 * 100; i++) picture.data.set(i < 50 * 200 ? [255, 0, 0, 255] : [0, 255, 0, 255], i * 4)
    const pixel = async (changes: Record<string, unknown>, x: number, y: number, over: object = photo) => {
      const { image } = await renderer.render(over as typeof photo, recipe('ascii', changes), { size: 500 })
      const at = (Math.round(y * (image.height - 1)) * image.width + Math.round(x * (image.width - 1))) * 4
      return [...image.data.subarray(at, at + 3)]
    }
    const gradient = { from: '#FF0000', to: '#0000FF' }
    const whole = { ...photo, picture }
    const plain = await renderer.render(photo, recipe('ascii', {}), { size: 500 })
    const without = await renderer.render(photo, recipe('ascii', { backdrop: 'picture' }), { size: 500 })
    return {
      color: await pixel({ backdrop: 'color', backdropColor: '#336699' }, 0.9, 0.5),
      faded: await pixel({ backdrop: 'color', backdropColor: '#FF0000', backdropOpacity: 0, color: { background: '#00FF00', ink: '#FFFFFF' } }, 0.9, 0.5),
      down: [await pixel({ backdrop: 'gradient', backdropGradient: gradient }, 0.9, 0), await pixel({ backdrop: 'gradient', backdropGradient: gradient }, 0.9, 1)],
      across: await pixel({ backdrop: 'gradient', backdropGradient: { ...gradient, angle: 90 } }, 1, 0),
      round: [await pixel({ backdrop: 'gradient', backdropGradient: { ...gradient, shape: 'radial' } }, 0.5, 0.5), await pixel({ backdrop: 'gradient', backdropGradient: { ...gradient, shape: 'radial' } }, 1, 0)],
      cover: [await pixel({ backdrop: 'picture' }, 0.9, 0.2, whole), await pixel({ backdrop: 'picture' }, 0.9, 0.8, whole)],
      contain: [await pixel({ backdrop: 'picture', backdropPicture: { fit: 'contain' } }, 0.9, 0.05, whole), await pixel({ backdrop: 'picture', backdropPicture: { fit: 'contain' } }, 0.9, 0.4, whole)],
      soft: await pixel({ backdrop: 'picture', backdropPicture: { softness: 1 } }, 0.9, 0.5, whole),
      fallsBack: String(plain.image.data) === String(without.image.data),
      missing: [engine.missingPicture(photo, recipe('ascii', { backdrop: 'picture' })), engine.missingPicture(whole, recipe('ascii', { backdrop: 'picture' })), engine.missingPicture(photo, recipe('ascii', {}))],
      tiles: await Promise.all(
        [{ backdrop: 'gradient', backdropGradient: { ...gradient, angle: 30 } }, { backdrop: 'picture' }].map(async (changes) => {
          const one = await renderer.render(whole, recipe('ascii', changes), { size: 700 })
          const many = await renderer.render(whole, recipe('ascii', changes), { size: 700, tileSize: 256 })
          return String(one.image.data) === String(many.image.data)
        }),
      ),
    }
  })
  const near = (got: number[] | undefined, want: number[]) =>
    want.forEach((channel, i) => expect(Math.abs(got![i]! - channel), `${got} for ${want}`).toBeLessThan(8))
  near(result.color, [0x33, 0x66, 0x99])
  near(result.faded, [0, 255, 0])
  near(result.down[0], [255, 0, 0])
  near(result.down[1], [0, 0, 255])
  near(result.across, [0, 0, 255])
  near(result.round[0], [255, 0, 0])
  near(result.round[1], [0, 0, 255])
  near(result.cover[0], [255, 0, 0])
  near(result.cover[1], [0, 255, 0])
  // The strip above a contained picture shows the look's color.
  near(result.contain[0], [0x2c, 0x08, 0x42])
  near(result.contain[1], [255, 0, 0])
  expect(result.soft[0]).toBeGreaterThan(60)
  expect(result.soft[1]).toBeGreaterThan(60)
  expect(result.fallsBack).toBe(true)
  expect(result.missing).toEqual([true, false, false])
  expect(result.tiles).toEqual([true, true])
})

test('an SVG carries the color, the gradient and the picture', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { effects, engine, output, portrait, recipe } = window.studio
    const renderer = engine.createRenderer(effects.registry)
    const photo = portrait()
    const picture = new ImageData(new Uint8ClampedArray(200 * 100 * 4).fill(200), 200, 100)
    const draw = async (changes: Record<string, unknown>, over: object = photo) => {
      const { svg, notice } = await output.toSvg(renderer, over as typeof photo, recipe('ascii', changes), { size: 500 })
      return { head: svg.slice(svg.indexOf('</style>'), svg.indexOf('<g ')), notice: notice ?? '' }
    }
    return {
      color: await draw({ backdrop: 'color', backdropColor: '#336699' }),
      linear: await draw({ backdrop: 'gradient', backdropGradient: { angle: 90 }, backdropOpacity: 0.5 }),
      radial: await draw({ backdrop: 'gradient', backdropGradient: { shape: 'radial' } }),
      picture: await draw({ backdrop: 'picture' }, { ...photo, picture }),
      missing: await draw({ backdrop: 'picture' }),
    }
  })
  expect(result.color.head).toContain('fill="#336699"')
  expect(result.linear.head).toContain('<linearGradient id="backdrop" gradientUnits="userSpaceOnUse" x1="0" y1="250" x2="400" y2="250">')
  expect(result.linear.head).toContain('fill="url(#backdrop)" opacity="0.5"')
  expect(result.radial.head).toContain('<radialGradient id="backdrop" gradientUnits="userSpaceOnUse" cx="200" cy="250"')
  // Twice as wide as tall, over a picture of 400 by 500.
  expect(result.picture.head).toContain('x="-300" y="0" width="1000" height="500"')
  expect(result.picture.notice).toBe('')
  expect(result.missing.notice).toContain('background picture')
})
