/** Merged pictures, as the renderer draws them. */
import { expect, test } from '@playwright/test'
import { open } from './support'

test.beforeEach(({ page }) => open(page))

/** Two looks that differ in style, backdrop, effects and motion. */
const left = { id: 'left', type: 'look', style: { id: 'ascii', params: { columns: 80 } }, post: [{ id: 'grain' }] }
const right = {
  id: 'right',
  type: 'look',
  style: { id: 'dither' },
  color: { background: '#FFFFFF', ink: '#D00000' },
  post: [{ id: 'vignette' }],
}
const merge = (more: object = {}) => ({ id: 'both', type: 'merge', inputs: ['left', 'right'], ...more })
const picture = (mergeNode: object = merge(), sides: object[] = [left, right]) => ({
  version: 2,
  adjust: { auto: false },
  nodes: [...sides, mergeNode],
})

test('where the mask shows one side alone, it is that side as its own export', async ({ page }) => {
  const results = await page.evaluate(
    async ({ picture, sides }) => {
      const { engine, effects, portrait, compare } = window.studio
      const renderer = engine.createRenderer(effects.registry)
      const photo = portrait()
      const merged = effects.parsePicture(picture) as import('../../src/engine').MergedRecipe
      const alone = await Promise.all(
        sides.map(async (_, i) => {
          const node = merged.nodes[i] as import('../../src/engine').LookNode
          return (await renderer.render(photo, engine.sideRecipe(merged, node), { size: 500 })).image
        }),
      )
      const { image } = await renderer.render(photo, merged, { size: 500 })
      // A gradient without softness from left to right: each half shows one side alone.
      const half = (from: number, to: number, data: Uint8ClampedArray) => {
        const part = new Uint8ClampedArray((to - from) * image.height * 4)
        for (let y = 0; y < image.height; y++) part.set(data.subarray((y * image.width + from) * 4, (y * image.width + to) * 4), y * (to - from) * 4)
        return { width: to - from, height: image.height, data: part }
      }
      // The two columns at the split are between the sides.
      const middle = image.width / 2
      return {
        first: compare(half(0, middle - 2, image.data), half(0, middle - 2, alone[0]!.data)).differing,
        second: compare(half(middle + 2, image.width, image.data), half(middle + 2, image.width, alone[1]!.data)).differing,
        sides: compare(alone[0]!, alone[1]!).differing,
      }
    },
    { picture: picture(merge({ mask: { source: 'gradient', softness: 0 } })), sides: [left, right] },
  )
  expect([results.first, results.second]).toEqual([0, 0])
  expect(results.sides).toBeGreaterThan(10_000)
})

test('tiles equal the whole frame, at every size, with effects over the merge and a merge inside it', async ({ page }) => {
  const nodes = [
    left,
    right,
    merge({ blend: 'screen', opacity: 0.7, mask: { source: 'light', softness: 0.3 }, post: [{ id: 'bloom' }] }),
    { id: 'third', type: 'look', style: { id: 'halftone' }, backdrop: 'transparent' },
    { id: 'all', type: 'merge', inputs: ['both', 'third'], mask: { source: 'person', softness: 0.4 }, post: [{ id: 'chromatic-aberration' }] },
  ]
  const results = await page.evaluate(
    async (nodes) => {
      const { engine, effects, portrait, compare } = window.studio
      const renderer = engine.createRenderer(effects.registry)
      const photo = portrait()
      const merged = effects.parsePicture({ version: 2, nodes })
      const out: number[] = []
      for (const size of [333, 900, 2600]) {
        const whole = await renderer.render(photo, merged, { size, tileSize: 4096 })
        const tiled = await renderer.render(photo, merged, { size, tileSize: 256 })
        out.push(compare(whole.image, tiled.image).differing)
      }
      // A part of a large picture, as the zoomed stage draws it.
      const region = { x: 120, y: 200, width: 300, height: 250 }
      const part = await renderer.render(photo, merged, { size: 900, region })
      const { image } = await renderer.render(photo, merged, { size: 900 })
      const cut = new Uint8ClampedArray(region.width * region.height * 4)
      for (let y = 0; y < region.height; y++) {
        const from = ((region.y + y) * image.width + region.x) * 4
        cut.set(image.data.subarray(from, from + region.width * 4), y * region.width * 4)
      }
      out.push(compare(part.image, { ...region, data: cut }).differing)
      return out
    },
    nodes,
  )
  expect(results).toEqual([0, 0, 0, 0])
})

test('the screen gets the pixels of the export, kept or not, and a changed side alone is drawn again', async ({ page }) => {
  const results = await page.evaluate(
    async ({ picture, changed }) => {
      const { engine, effects, portrait, compare } = window.studio
      const renderer = engine.createRenderer(effects.registry)
      const photo = portrait()
      const sides = { owner: 'stage', nodes: ['left', 'right', 'both'] }
      const read = (bitmap: ImageBitmap) => {
        const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d', { willReadFrequently: true })!
        context.drawImage(bitmap, 0, 0)
        bitmap.close()
        return context.getImageData(0, 0, context.canvas.width, context.canvas.height)
      }
      const out: number[] = []
      for (const each of [picture, changed, picture]) {
        const merged = effects.parsePicture(each)
        const shown = read(await renderer.renderBitmap(photo, merged, { size: 400, sides }))
        const fresh = engine.createRenderer(effects.registry)
        out.push(compare(shown, (await fresh.render(photo, merged, { size: 400 })).image).differing)
        fresh.dispose()
      }
      const kept = renderer.keptSideBytes
      // A recipe without a merge lets go of what the merged one kept.
      renderer.render(photo, effects.parseRecipe({ version: 1, style: { id: 'ascii' } }), { size: 400, sides: { owner: 'stage', nodes: [] } })
      return { out, kept, after: renderer.keptSideBytes }
    },
    // Opaque sides over an opaque canvas, which reads back without rounding.
    { picture: picture(), changed: picture(merge(), [left, { ...right, post: [] }]) },
  )
  expect(results.out).toEqual([0, 0, 0])
  expect(results.kept).toBeGreaterThan(0)
  expect(results.after).toBe(0)
})

test('a mask without a cutout: person covers all, background nothing', async ({ page }) => {
  const results = await page.evaluate(
    async ({ person, background, sides }) => {
      const { engine, effects, portrait, compare } = window.studio
      const renderer = engine.createRenderer(effects.registry)
      const { image } = portrait()
      const draw = async (input: object) => (await renderer.render({ image }, effects.parsePicture(input), { size: 400 })).image
      const merged = effects.parsePicture(person) as import('../../src/engine').MergedRecipe
      const alone = await Promise.all(
        sides.map(async (_, i) => (await renderer.render({ image }, engine.sideRecipe(merged, merged.nodes[i] as never), { size: 400 })).image),
      )
      return [compare(await draw(person), alone[1]!).differing, compare(await draw(background), alone[0]!).differing]
    },
    {
      person: picture(merge({ mask: { source: 'person' } })),
      background: picture(merge({ mask: { source: 'background' } })),
      sides: [left, right],
    },
  )
  expect(results).toEqual([0, 0])
})

test('a merged loop ends where it began, with other motion on each side', async ({ page }) => {
  const nodes = [
    { ...left, post: [{ id: 'grain', params: { rate: 12 } }] },
    { ...right, style: { id: 'braille' }, motion: { effects: [{ id: 'shimmer', params: { rate: 0.66 } }] } },
    merge({ mask: { source: 'gradient' }, post: [{ id: 'wave', params: { rate: 0.66 } }] }),
  ]
  const results = await page.evaluate(
    async (nodes) => {
      const { engine, effects, portrait, compare } = window.studio
      const renderer = engine.createRenderer(effects.registry)
      const merged = effects.parsePicture({ version: 2, seconds: 4, nodes })
      const at = async (phase: number) => (await renderer.render(portrait(), merged, { size: 300, phase })).image
      const [start, end, half] = [await at(0), await at(1), await at(0.375)]
      // With one side moving and no effect over the merge, that side's motion has to show.
      const sides = []
      for (const moving of [0, 1]) {
        const alone = effects.parsePicture({
          version: 2,
          seconds: 4,
          nodes: [
            ...nodes.slice(0, 2).map((node, i) => (i === moving ? node : { ...node, post: [], motion: undefined })),
            { ...nodes[2], post: [] },
          ],
        })
        const frame = async (phase: number) => (await renderer.render(portrait(), alone, { size: 300, phase })).image
        sides.push(compare(await frame(0), await frame(0.5)).differing > 100)
      }
      return [compare(start, end).differing, compare(start, half).differing > 1000, compare(await at(0.375), half).differing, ...sides]
    },
    nodes,
  )
  expect(results).toEqual([0, true, 0, true, true])
})

test('a side is drawn once for its own preview and for the merge, and again only when it changes', async ({ page }) => {
  const calls = await page.evaluate(
    async ({ picture, changed, side }) => {
      const { engine, effects, portrait } = window.studio
      let count = 0
      for (const name of ['drawArrays', 'drawArraysInstanced'] as const) {
        const draw = WebGL2RenderingContext.prototype[name] as (...args: number[]) => void
        WebGL2RenderingContext.prototype[name] = function (this: WebGL2RenderingContext, ...args: number[]) {
          count++
          draw.apply(this, args)
        } as never
      }
      const renderer = engine.createRenderer(effects.registry)
      const photo = portrait()
      const nodes = ['left', 'right', 'both']
      const drawn = async (input: object, self?: string) => {
        count = 0
        ;(await renderer.renderBitmap(photo, effects.parsePicture(input), { size: 400, sides: { owner: 'flow', nodes, ...(self && { self }) } })).close()
        return count
      }
      const merged = effects.parsePicture(picture) as import('../../src/engine').MergedRecipe
      const own = (i: number) => engine.sideRecipe(merged, merged.nodes[i] as import('../../src/engine').LookNode)
      // Each side first, as its own preview draws it.
      const left = await drawn(own(0), 'left')
      const right = await drawn(own(1), 'right')
      const both = await drawn(picture)
      const again = await drawn(picture)
      const one = await drawn(changed)
      const single = await drawn(side)
      return { left, right, both, again, one, single }
    },
    { picture: picture(), changed: picture(merge(), [left, { ...right, post: [] }]), side: { version: 1, adjust: { auto: false }, faceDetail: 0.5, ...{ style: left.style, post: left.post } } },
  )
  // The sides are there already, so the merge blends them and draws nothing else.
  expect(calls.both).toBeLessThan(Math.min(calls.left, calls.right))
  // Nothing is blended again, so only the finished picture is put on the canvas.
  expect(calls.again).toBeLessThan(calls.both)
  expect(calls.one).toBeGreaterThan(calls.both)
  expect(calls.one).toBeLessThan(calls.left + calls.right)
})

test('a node that several merges take in is drawn once in a rendering, with effects that read a reduced copy too', async ({ page }) => {
  const calls = await page.evaluate(
    async ({ left, right }) => {
      const { engine, effects, portrait } = window.studio
      let count = 0
      for (const name of ['drawArrays', 'drawArraysInstanced'] as const) {
        const draw = WebGL2RenderingContext.prototype[name] as (...args: number[]) => void
        WebGL2RenderingContext.prototype[name] = function (this: WebGL2RenderingContext, ...args: number[]) {
          count++
          draw.apply(this, args)
        } as never
      }
      const renderer = engine.createRenderer(effects.registry)
      const photo = portrait()
      const drawn = async (merges: [string, string][], post: object[]) => {
        const nodes = [left, right, ...merges.map((inputs, i) => ({ id: `m${i}`, type: 'merge', inputs, post }))]
        count = 0
        await renderer.render(photo, effects.parsePicture({ version: 2, adjust: { auto: false }, nodes }), { size: 900 })
        return count
      }
      const chain: [string, string][] = [['left', 'right'], ['m0', 'left'], ['m1', 'right'], ['m2', 'm0']]
      await drawn([chain[0]!], [])
      const plain = { one: await drawn([chain[0]!], []), four: await drawn(chain, []) }
      const bloom = [{ id: 'bloom' }]
      return { ...plain, bloomOne: await drawn([chain[0]!], bloom), bloomFour: await drawn(chain, bloom) }
    },
    { left, right },
  )
  // Three blends more, and no look drawn again.
  expect(calls.four).toBe(calls.one + 3)
  // Each effect runs at the full size over one blend of each size it reads.
  expect(calls.bloomFour - calls.bloomOne).toBeLessThan(4 * (calls.bloomOne - calls.one + 4))
})

test('lets go of the masks of a merge that is gone, and of a mask that was taken off', async ({ page }) => {
  const bytes = await page.evaluate(
    async ({ picture, plain, side }) => {
      const { engine, effects, portrait } = window.studio
      const renderer = engine.createRenderer(effects.registry)
      const photo = portrait()
      const after = async (input: object, nodes: string[]) => {
        ;(await renderer.renderBitmap(photo, effects.parsePicture(input), { size: 400, sides: { owner: 'flow', nodes } })).close()
        return renderer.keptSideBytes
      }
      const all = ['left', 'right', 'both']
      return { masked: await after(picture, all), unmasked: await after(plain, all), back: await after(picture, all), gone: await after(side, []) }
    },
    {
      picture: picture(merge({ mask: { source: 'gradient' } })),
      plain: picture(),
      side: { version: 1, style: left.style },
    },
  )
  // The mask is held beside the three drawings, and only as long as a merge wears it.
  expect(bytes.masked).toBeGreaterThan(bytes.unmasked)
  expect(bytes.back).toBe(bytes.masked)
  expect(bytes.gone).toBe(0)
})

test('a merged picture comes through a graphics context lost at any of its draws', async ({ page }) => {
  const results = await page.evaluate(
    async ({ left, right }) => {
      const { engine, effects, portrait, compare } = window.studio
      let count = 0
      let lost = 0
      for (const name of ['drawArrays', 'drawArraysInstanced'] as const) {
        const draw = WebGL2RenderingContext.prototype[name] as (...args: number[]) => void
        WebGL2RenderingContext.prototype[name] = function (this: WebGL2RenderingContext, ...args: number[]) {
          if (++count === lost) this.getExtension('WEBGL_lose_context')!.loseContext()
          draw.apply(this, args)
        } as never
      }
      const merge = (id: string, inputs: [string, string], post: object[] = []) => ({ id, type: 'merge', inputs, post })
      const pictures = {
        'a shared node': [left, right, merge('m', ['left', 'right']), merge('top', ['m', 'left'])],
        'bloom over a merge': [left, right, merge('top', ['left', 'right'], [{ id: 'bloom' }])],
      }
      const renderer = engine.createRenderer(effects.registry)
      const failures: string[] = []
      for (const [name, nodes] of Object.entries(pictures)) {
        const picture = effects.parsePicture({ version: 2, adjust: { auto: false }, nodes })
        const draw = async () => (await renderer.render(portrait(), picture, { size: 300 })).image
        lost = 0
        count = 0
        const whole = await draw()
        const draws = count
        for (let at = 1; at <= draws; at++) {
          count = 0
          lost = at
          try {
            const differing = compare(await draw(), whole).differing
            if (differing) failures.push(`${name}, draw ${at}: ${differing} pixels differ`)
          } catch (error) {
            failures.push(`${name}, draw ${at}: ${(error as Error).message}`)
          }
        }
      }
      return failures
    },
    { left, right },
  )
  expect(results).toEqual([])
})

test('a graphics context lost at any draw of a merged picture leaves no drawing behind in the next one', async ({ page }) => {
  const results = await page.evaluate(
    async ({ left, right }) => {
      const { engine, effects, portrait } = window.studio
      let count = 0
      let lost = 0
      const proto = WebGL2RenderingContext.prototype as unknown as Record<string, (...args: unknown[]) => unknown>
      for (const name of ['drawArrays', 'drawArraysInstanced']) {
        const draw = proto[name]!
        proto[name] = function (this: WebGL2RenderingContext, ...args: unknown[]) {
          if (++count === lost) this.getExtension('WEBGL_lose_context')!.loseContext()
          return draw.apply(this, args)
        }
      }
      /** The textures and framebuffers that each context holds. */
      const live = new WeakMap<object, Set<object>>()
      const held = (gl: object) => live.get(gl) ?? live.set(gl, new Set()).get(gl)!
      for (const kind of ['Texture', 'Framebuffer']) {
        const [create, remove] = [proto[`create${kind}`]!, proto[`delete${kind}`]!]
        proto[`create${kind}`] = function (this: object) {
          const made = create.apply(this) as object
          held(this).add(made)
          return made
        }
        proto[`delete${kind}`] = function (this: object, ...args: unknown[]) {
          held(this).delete(args[0] as object)
          return remove.apply(this, args)
        }
      }
      const merge = (id: string, inputs: [string, string], post: object[] = []) => ({ id, type: 'merge', inputs, post })
      const pictures = {
        'a shared node': [left, right, merge('m', ['left', 'right']), merge('top', ['m', 'left'])],
        'bloom over a merge': [left, right, merge('top', ['left', 'right'], [{ id: 'bloom' }])],
      }
      const leftOver: string[] = []
      for (const [name, nodes] of Object.entries(pictures)) {
        const renderer = engine.createRenderer(effects.registry)
        const picture = effects.parsePicture({ version: 2, adjust: { auto: false }, nodes })
        const draw = async () => {
          await renderer.render(portrait(), picture, { size: 300 })
          return held(renderer.context).size
        }
        /** What a rendering leaves in a context that was new when it started. */
        const fresh = async () => {
          renderer.context.getExtension('WEBGL_lose_context')!.loseContext()
          await new Promise((done) => setTimeout(done, 50))
          return draw()
        }
        lost = 0
        count = 0
        await draw()
        const draws = count
        const clean = await fresh()
        for (let at = 1; at <= draws; at++) {
          await fresh()
          count = 0
          lost = at
          const after = await draw()
          lost = 0
          if (after > clean) leftOver.push(`${name}, draw ${at}: ${after - clean} objects more`)
        }
      }
      return leftOver
    },
    { left, right },
  )
  expect(results).toEqual([])
})
