import { expect, test } from '@playwright/test'
import { open, save } from '../support'

test.beforeEach(async ({ page }) => open(page))

test('long reaches fit a small texture limit, the same as in one piece', async ({ page }) => {
  test.fail()
  const differing = await page.evaluate(async () => {
    const { effects, engine, portrait, recipe, compare } = window.studio
    const photo = portrait()
    const post = [
      { id: 'zoom-blur', params: { amount: 0.12 } },
      { id: 'tilt-blur', params: { amount: 0.035 } },
    ]
    const look = recipe('ascii', { post })
    const roomy = engine.createRenderer(effects.registry)
    const whole = await roomy.render(photo, look, { size: 2048, tileSize: 2048 })
    // A context is made at the first use, and asks for its limit then.
    const limit = WebGL2RenderingContext.prototype.getParameter
    WebGL2RenderingContext.prototype.getParameter = function (name) {
      return name === this.MAX_TEXTURE_SIZE ? 1024 : limit.call(this, name)
    }
    const small = engine.createRenderer(effects.registry)
    const tiled = await small.render(photo, look, { size: 2048 })
    WebGL2RenderingContext.prototype.getParameter = limit
    return compare(whole.image, tiled.image).differing
  })
  expect(differing).toBe(0)
})

test('all the post effects in small tiles are identical to one piece', async ({ page }) => {
  const differing = await page.evaluate(async () => {
    const { effects, engine, portrait, recipe, compare } = window.studio
    const renderer = engine.createRenderer(effects.registry)
    const photo = portrait()
    const look = recipe('ascii', { post: effects.registry.post.map(({ id }) => ({ id })) })
    const whole = await renderer.render(photo, look, { size: 1000, tileSize: 2048 })
    const tiled = await renderer.render(photo, look, { size: 1000, tileSize: 256 })
    return compare(whole.image, tiled.image).differing
  })
  expect(differing).toBe(0)
})

test('the drop shadow lies under the soft edge of a transparent image', async ({ page }) => {
  test.fail()
  const result = await page.evaluate(async () => {
    const { effects, engine, portrait, recipe, png } = window.studio
    const renderer = engine.createRenderer(effects.registry)
    const photo = portrait()
    const draw = async (post: object[]) => {
      const look = recipe('full-block', { color: { mode: 'photo' }, backdrop: 'transparent', post })
      return (await renderer.render(photo, look, { size: 750 })).image
    }
    const plain = await draw([])
    const shaded = await draw([{ id: 'drop-shadow' }])
    // Under the subject, a black shadow leaves its color times alpha as it was.
    let tinted = 0
    for (let i = 0; i < plain.data.length; i++) {
      if (i % 4 === 3) continue
      const alpha = i - (i % 4) + 3
      if (Math.abs(plain.data[i]! * plain.data[alpha]! - shaded.data[i]! * shaded.data[alpha]!) > 3 * 255) tinted++
    }
    return { tinted, full: await png(shaded) }
  })
  save('post/drop-shadow-under.png', result.full)
  expect(result.tinted).toBe(0)
})
