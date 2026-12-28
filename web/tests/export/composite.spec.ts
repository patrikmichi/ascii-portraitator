/** SVG and text of pictures of several layers, drawn in the browser. */
import { expect, test } from '@playwright/test'
import { open } from '../rendering/support'

test.beforeEach(({ page }) => open(page))

/** Solid blocks on both sides of the cutout, so that a wrong edge shows. */
const pair = {
  params: { columns: 40 },
  color: { mode: 'photo' },
  layers: [{ style: { id: 'full-block', params: { columns: 40 } }, area: 'background', color: { mode: 'photo' } }],
}

const pictures = {
  'subject and background over an opaque backdrop': { changes: { ...pair, backdrop: 'color', backdropColor: '#00FF00' }, plus: false },
  'subject and background without a backdrop': { changes: { ...pair, backdrop: 'transparent' }, plus: true },
  'a blended layer of the whole photo': {
    changes: {
      params: { columns: 40 },
      layers: [
        { style: { id: 'ascii', params: { columns: 40 } }, area: 'all', blend: 'screen', opacity: 0.7, font: 'jetbrains' },
      ],
    },
    plus: false,
  },
}

for (const [name, { changes, plus }] of Object.entries(pictures)) {
  test(`SVG looks like the PNG: ${name}`, async ({ page }) => {
    const result = await page.evaluate(async (changes) => {
      const { effects, engine, output, portrait, recipe, compare, cellColors } = window.studio
      const renderer = engine.createRenderer(effects.registry)
      const photo = portrait()
      const look = recipe('full-block', changes)
      const { image } = await renderer.render(photo, look, { size: 600 })
      const { svg } = await output.toSvg(renderer, photo, look, { size: 600 })
      const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
      const drawn = new Image()
      drawn.src = url
      await drawn.decode()
      URL.revokeObjectURL(url)
      const context = new OffscreenCanvas(image.width, image.height).getContext('2d', { willReadFrequently: true })!
      context.drawImage(drawn, 0, 0, image.width, image.height)
      const got = context.getImageData(0, 0, image.width, image.height)
      const { mean, beyond } = compare(cellColors(got, 120, 150), cellColors(image, 120, 150), 32)
      return { mean, beyond, plus: svg.includes('plus-lighter') }
    }, changes)
    expect(result.mean).toBeLessThan(6)
    expect(result.beyond).toBeLessThan(0.02)
    expect(result.plus).toBe(plus)
  })
}

test('SVG and text name the layer that has no such form, and leave out what is not drawn', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { effects, engine, output, portrait, recipe } = window.studio
    const renderer = engine.createRenderer(effects.registry)
    const photo = portrait()
    const failure = (work: Promise<unknown>) => work.then(() => '', (error: Error) => error.message)
    const halftone = { style: { id: 'halftone' } }
    const look = recipe('ascii', { layers: [halftone, { style: { id: 'braille' }, name: 'Dots', area: 'background' }] })
    const uncut = await output.toSvg(renderer, { image: photo.image }, recipe('ascii', { layers: [{ ...halftone, hidden: true }, { style: { id: 'braille' }, area: 'background' }] }), { size: 300 })
    return {
      svg: await failure(output.toSvg(renderer, photo, look, { size: 300 })),
      top: await output.renderText(renderer, photo, look),
      own: await output.renderText(renderer, photo, look, 0),
      chosen: await failure(output.renderText(renderer, photo, look, 1)),
      alone: await output.renderText(renderer, photo, recipe('ascii')),
      notice: uncut.notice,
    }
  })
  expect(result.svg).toContain('Layer 2 (halftone) has no SVG form')
  expect(result.chosen).toContain('Layer 2 (halftone) has no text form')
  // The topmost text layer, and nothing where the subject is in front of it.
  const middle = (text: string) => {
    const lines = text.split('\n')
    const line = lines[Math.floor(lines.length / 2)]!
    return line.slice(line.length * 0.45, line.length * 0.55)
  }
  expect(result.top).toContain('⠀')
  expect(middle(result.top).replace(/[ ⠀]/g, '')).toBe('')
  // A background layer does not move the subject's characters.
  expect(result.own).toBe(result.alone)
  expect(result.notice).toContain('background layers are left out')
})
