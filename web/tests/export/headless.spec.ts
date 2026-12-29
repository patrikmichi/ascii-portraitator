import { expect, test, type Page } from '@playwright/test'
import { open } from '../rendering/support'

test.beforeEach(({ page }) => open(page))

/**
 * Runs a job on the page the binary drives, with a photo whose left half is `left` opaque.
 * A photo of `none` cannot be read, so that a job which is not refused at once fails.
 */
function run(page: Page, changes: object, left: number | 'none' = 1) {
  return page.evaluate(
    async ([changes, left]) => {
      await import('/src/headless/main.ts' as string)
      let photo = 'data:,'
      if (left !== 'none') {
        const canvas = document.createElement('canvas')
        canvas.width = canvas.height = 64
        const context = canvas.getContext('2d')!
        context.fillStyle = '#888'
        context.fillRect(32, 0, 32, 64)
        context.globalAlpha = left
        context.fillRect(0, 0, 32, 64)
        photo = canvas.toDataURL()
      }
      const real = window.fetch
      window.fetch = (url, init) => (String(url).startsWith('result:') ? Promise.resolve(new Response()) : real(url, init))
      try {
        const job = { photo, result: 'result:', size: 200, format: 'png', ...(changes as object) }
        const report = await window.portraitator.run(job as never)
        // A text is told with the style that wrote it.
        const outputs = report.outputs.map(({ format, style }) => (format === 'text' ? `${format} ${style}` : format))
        return { refused: report.refused, outputs }
      } finally {
        window.fetch = real
      }
    },
    [changes, left] as const,
  )
}

const ascii = { style: { id: 'ascii' } }
const dither = { style: { id: 'dither' } }
const recipe = (bottom: object, ...layers: object[]) => ({ version: 1, ...bottom, layers })

test('a character that the font of an upper layer lacks refuses the job before the photo is read', async ({ page }) => {
  const upper = { style: { id: 'ascii', params: { custom: ' 漢' } } }
  const report = await run(page, { recipe: recipe(ascii, upper) }, 'none')
  expect(report.refused).toContain('漢')
  expect(report.refused).toContain('layers[0].style.params')
})

test('a layer that is not drawn refuses nothing', async ({ page }) => {
  const lacking = { style: { id: 'ascii', params: { custom: ' 漢' } } }
  const report = await run(page, { recipe: recipe(ascii, { ...lacking, opacity: 0 }, { ...lacking, hidden: true }), matte: 'keep' })
  expect(report).toEqual({ outputs: ['png'] })
})

test('without a cutout, a background layer without an SVG form does not refuse the SVG', async ({ page }) => {
  const report = await run(page, { recipe: recipe(ascii, { ...dither, area: 'background' }), format: 'svg', matte: 'keep' })
  expect(report).toEqual({ outputs: ['svg'] })
})

for (const [matte, left] of [
  ['keep', 1],
  ['auto', 0],
] as const) {
  test(`without a cutout, a text job that only a background layer could fill is refused, matte ${matte}`, async ({ page }) => {
    const report = await run(page, { recipe: recipe(dither, { ...ascii, area: 'background' }), format: 'text', matte }, left)
    expect(report.outputs).toEqual([])
    expect(report.refused).toContain('no text form')
  })
}

test('a letter that the font of a text lacks refuses the job before the photo is read', async ({ page }) => {
  const report = await run(page, { recipe: { version: 1, ...ascii, texts: [{ content: 'Nine lives 漢', font: 'bebas' }] } }, 'none')
  expect(report.refused).toContain('"Nine lives 漢"')
})

test('a text in a script that needs shaping refuses the job before the photo is read', async ({ page }) => {
  const report = await run(page, { recipe: { version: 1, ...ascii, texts: [{ content: 'سلام', font: 'dejavu' }] } }, 'none')
  expect(report.refused).toContain('join letters or run right to left')
})

const overTitle = { content: 'Nine lives 漢', font: 'bebas' }

test('a text file leaves out a title over the picture, so a letter it lacks does not refuse the job', async ({ page }) => {
  const report = await run(page, { recipe: { version: 1, ...ascii, texts: [overTitle] }, format: 'text', matte: 'keep' })
  expect(report).toEqual({ outputs: ['text ascii'] })
})

test('a letter refuses a text file from a title in the photo, and one with a preview from any title', async ({ page }) => {
  for (const [texts, preview] of [
    [[{ ...overTitle, into: true }], false],
    [[overTitle], true],
  ] as const) {
    const report = await run(page, { recipe: { version: 1, ...ascii, texts }, format: 'text', preview }, 'none')
    expect(report.refused).toContain('"Nine lives 漢"')
  }
})

test('a transparent photo is not refused for a background layer that would be left out', async ({ page }) => {
  const job = { recipe: recipe(ascii, { ...dither, area: 'background' }), format: 'svg' }
  expect(await run(page, job, 0)).toEqual({ outputs: ['svg'] })
  // An opaque photo is cut out, so the layer counts, and the job is refused before that.
  expect((await run(page, job)).refused).toContain('no SVG form')
})

test('a text file alone is not refused for a character of a layer it does not write', async ({ page }) => {
  const lacking = { style: { id: 'ascii', params: { custom: ' 漢' } } }
  const report = await run(page, { recipe: recipe(lacking, ascii), format: 'text', matte: 'keep' })
  expect(report).toEqual({ outputs: ['text ascii'] })
})

test('a text is told with the style of the layer that wrote it', async ({ page }) => {
  const report = await run(page, { recipe: recipe(ascii, { style: { id: 'braille' } }), format: 'text', matte: 'keep' })
  expect(report).toEqual({ outputs: ['text braille'] })
})

test('a recipe without a style draws dither', async ({ page }) => {
  expect(await run(page, { recipe: { version: 1 }, format: 'png', matte: 'keep' })).toEqual({ outputs: ['png'] })
  // What is set for dither then applies, and it has no SVG form.
  const job = { recipe: { version: 1 }, sets: [{ effect: 'dither', param: 'columns', value: '40' }], format: 'svg' }
  expect((await run(page, job, 'none')).refused).toBe('The dither style has no SVG form.')
})
