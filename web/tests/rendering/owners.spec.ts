import { expect, test } from '@playwright/test'
import { open } from './support'

test.beforeEach(({ page }) => open(page))

test('each named picture of one photo keeps its cells beside the others, until it is forgotten', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { effects, engine, portrait } = window.studio
    let made = 0
    const registry = {
      ...effects.registry,
      styles: effects.registry.styles.map((style) => ({ ...style, cells: (context: never) => (made++, style.cells(context)) })),
    }
    const photo = portrait()
    // One style for both, with what would have them develop and letter the photo anew in turn.
    const recipe = (seed: number, columns: number, content: string) =>
      effects.parseRecipe({
        version: 1,
        seed,
        adjust: { contrast: 0.2 },
        style: { id: 'ascii', params: { columns } },
        texts: [{ content, into: true }],
      })
    const [first, second] = [recipe(1, 60, 'ONE'), recipe(2, 90, 'TWO')]
    const renderer = engine.createRenderer(registry)
    const draw = async (of: typeof first, owner?: string) => {
      const picture = await renderer.renderBitmap(photo, of, { size: 400, preview: true, ...(owner !== undefined && { owner }) })
      const context = new OffscreenCanvas(picture.width, picture.height).getContext('2d', { willReadFrequently: true })!
      context.drawImage(picture, 0, 0)
      picture.close()
      return context.getImageData(0, 0, context.canvas.width, context.canvas.height).data.join()
    }
    const count = async (work: () => Promise<unknown>) => {
      const before = made
      await work()
      return made - before
    }
    const inTurn = (a?: string, b?: string) => async () => {
      for (let i = 0; i < 3; i++) {
        await draw(first, a)
        await draw(second, b)
      }
    }
    const unnamed = await count(inTurn())
    const pictures = [await draw(first), await draw(second)]
    const named = await count(inTurn('a', 'b'))
    const same = [(await draw(first, 'a')) === pictures[0], (await draw(second, 'b')) === pictures[1]]
    const before = renderer.keptBytes
    renderer.forget('a')
    const freed = before - renderer.keptBytes
    const after = [await count(() => draw(second, 'b')), await count(() => draw(first, 'a'))]
    return { unnamed, named, same, freed: freed > 0, after }
  })
  expect(result).toEqual({ unnamed: 6, named: 2, same: [true, true], freed: true, after: [0, 1] })
})
