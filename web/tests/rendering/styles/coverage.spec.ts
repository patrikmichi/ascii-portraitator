import { expect, test } from '@playwright/test'
import { open } from '../support'

test.beforeEach(({ page }) => open(page))

test('a facet left out gives no color to the edge of the one beside it', async ({ page }) => {
  const darkest = await page.evaluate(async () => {
    const { effects, engine, recipe } = window.studio
    const renderer = engine.createRenderer(effects.registry)
    // White on the left and black on the right, parted where facets meet.
    const image = new ImageData(2400, 2000)
    for (let i = 0; i < image.data.length; i += 4) image.data.set([0, 0, 0, 255], i)
    for (let i = 0; i < image.data.length; i += 4) if ((i / 4) % 2400 < 1100) image.data.fill(255, i, i + 3)
    const look = recipe('low-poly', {
      params: { columns: 24, irregularity: 0, relief: 0 },
      color: { mode: 'palette', background: '#000000', ink: '#FFFFFF' },
      backdrop: 'transparent',
      intensity: { coverage: 11 / 24 },
    })
    const { data } = (await renderer.render({ image }, look, { size: 601 })).image
    let darkest = 255
    for (let i = 0; i < data.length; i += 4) if (data[i + 3]! > 8) darkest = Math.min(darkest, data[i]!)
    return darkest
  })
  expect(darkest).toBeGreaterThan(240)
})

test('what coverage keeps is drawn as with everything marked', async ({ page }) => {
  const failed = await page.evaluate(async () => {
    const { effects, engine, portrait, recipe } = window.studio
    const renderer = engine.createRenderer(effects.registry)
    const photo = portrait()
    const failed: string[] = []
    // Styles whose marks share no edge pixels, so that every pixel kept is one of the whole picture.
    for (const id of ['stained-glass', 'triangles']) {
      const draw = async (coverage: number) =>
        (await renderer.render(photo, recipe(id, { backdrop: 'transparent', intensity: { coverage } }), { size: 600 })).image
      const whole = await draw(1)
      const part = await draw(0.5)
      let other = 0
      let kept = 0
      for (let i = 0; i < part.data.length; i += 4) {
        if (part.data[i + 3] !== 255) continue
        kept++
        if ([0, 1, 2, 3].some((c) => part.data[i + c] !== whole.data[i + c])) other++
      }
      if (other || kept < 10_000) failed.push(`${id}: ${other} of ${kept} pixels differ`)
    }
    return failed
  })
  expect(failed).toEqual([])
})

test('the fields that free styles draw from are the same at any coverage', async ({ page }) => {
  const failed = await page.evaluate(async () => {
    const { effects, engine, portrait, recipe } = window.studio
    const renderer = engine.createRenderer(effects.registry)
    const photo = portrait()
    const failed: string[] = []
    const styles = ['cmyk-halftone', 'comic', 'concentric-rings', 'contour-map', 'flow-lines', 'oil-paint']
    for (const id of [...styles, 'paper-cut', 'pencil-sketch', 'risograph', 'spiral', 'woodcut']) {
      const draw = async (coverage: number) =>
        renderer.render(photo, recipe(id, { backdrop: 'transparent', intensity: { coverage } }), { size: 600 })
      const whole = await draw(1)
      const part = await draw(0.5)
      const { columns, rows } = part.cells
      const { width, height } = part.image
      // The pixels with only kept marks around them.
      let other = 0
      let inside = 0
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const column = Math.floor((x * columns) / width)
          const row = Math.floor((y * rows) / height)
          let surrounded = true
          for (let dy = -2; dy <= 2 && surrounded; dy++) {
            for (let dx = -2; dx <= 2; dx++) {
              const near = (row + dy) * columns + column + dx
              if (part.cells.kept![near] !== 2) surrounded = false
            }
          }
          if (!surrounded) continue
          inside++
          const i = (y * width + x) * 4
          // Paper cut casts its shadows from sheets beyond the cells around.
          if (id !== 'paper-cut' && [0, 1, 2, 3].some((c) => part.image.data[i + c] !== whole.image.data[i + c])) other++
        }
      }
      if (other || inside < 1000) failed.push(`${id}: ${other} of ${inside} pixels differ`)
    }
    return failed
  })
  expect(failed).toEqual([])
})

test('what coverage keeps is drawn the same up to where it leaves marks out, in every style', async ({ page }) => {
  test.slow()
  const failed = await page.evaluate(async () => {
    const { effects, engine, recipe } = window.studio
    // Rings of light and dark, opaque, so that every cell is in a mark.
    const image = new ImageData(768, 768)
    for (let i = 0; i < 768 * 768; i++) {
      const tone = 128 + 90 * Math.sin(Math.hypot((i % 768) - 300, Math.floor(i / 768) - 340) / 34)
      image.data.set([tone, tone * 0.8, tone * 0.65, 255], i * 4)
    }
    /** How far the marks of a style reach beyond their own cell, in cells; the others stay inside it. */
    const reach: Record<string, number> = {
      halftone: 1, stipple: 1, 'hex-mosaic': 1, knit: 1, mosaic: 1, led: 2, 'toy-bricks': 4, 'circle-packing': 14,
      'low-poly': 2, 'stained-glass': 2, triangles: 4, 'cmyk-halftone': 1, comic: 1, 'concentric-rings': 1,
      'contour-map': 1, 'flow-lines': 1, 'oil-paint': 1, 'paper-cut': 12, 'pencil-sketch': 1, risograph: 1,
      spiral: 1, woodcut: 1,
    }
    const failed: string[] = []
    for (const style of effects.registry.styles) {
      // Keeps the marks of the left half, whichever the style would rather keep.
      const halved: typeof style = {
        ...style,
        cells: (context) => {
          const grid = style.cells(context)
          const { columns, coverage, marks } = grid
          if (!marks) return grid
          const across = new Float64Array(marks.strength.length)
          const size = new Float64Array(marks.strength.length)
          coverage.forEach((covered, cell) => {
            const mark = marks.of ? marks.of[cell]! : cell
            if (mark < 0 || !covered) return
            const column = cell % columns
            // The cells of the triangle lattice run along a slant.
            const x = style.id === 'triangles' ? Math.floor(column / 2) - Math.floor(cell / columns / 2) / 1 - 1 + Math.floor(cell / columns) / 2 : column
            across[mark]! += x + 0.5
            size[mark]!++
          })
          const middle = style.id === 'triangles' ? (columns / 2 - 2) / 2 : columns / 2
          let left = 0
          let all = 0
          const strength = marks.strength.map((value, mark) => {
            if (Number.isNaN(value) || !size[mark]) return NaN
            const kept = across[mark]! / size[mark]! < middle
            const weight = (marks as { weight?: Float64Array }).weight?.[mark] ?? size[mark]!
            all += weight
            if (kept) left += weight
            return kept ? 1 : 0
          })
          grid.marks = { ...marks, strength }
          engine.leaveOut(grid, left / all)
          delete grid.marks
          return grid
        },
      }
      const registry = { ...effects.registry, styles: effects.registry.styles.map((each) => (each === style ? halved : each)) }
      // Cells are kept from one rendering to the next, so each picture has a renderer of its own.
      const draw = async (of: typeof effects.registry, coverage: number) => {
        const renderer = engine.createRenderer(of)
        // On the sheet, where a cell in its color and no cell at all are alike.
        const look = recipe(style.id, { intensity: { coverage } })
        const drawn = await renderer.render({ image }, look, { size: 768 })
        renderer.dispose()
        return drawn
      }
      const whole = await draw(effects.registry, 1)
      const part = await draw(registry, 0.5)
      const { columns } = part.cells
      const across = style.id === 'triangles' ? columns / 2 - 2 : columns
      const end = Math.floor(768 / 2 - (reach[style.id] ?? 0) * (768 / across))
      let other = 0
      let drawn = 0
      for (let y = 0; y < 768; y++) {
        for (let x = 0; x < end; x++) {
          const i = (y * 768 + x) * 4
          if ([0, 1, 2].some((c) => whole.image.data[i + c] !== whole.image.data[c])) drawn++
          if ([0, 1, 2, 3].some((c) => part.image.data[i + c] !== whole.image.data[i + c])) other++
        }
      }
      if (other || drawn < 2000) failed.push(`${style.id}: ${other} of ${drawn} drawn pixels differ`)
    }
    return failed
  })
  expect(failed).toEqual([])
})

test('the visible marks kept are the share of those there are, in every style', async ({ page }) => {
  test.slow()
  const failed = await page.evaluate(async () => {
    const { effects, engine, recipe } = window.studio
    const size = 960
    /** Styles whose marks reach into the cells around, which all of them then ink, whichever are kept. */
    const spread = ['halftone', 'stipple', 'hex-mosaic', 'knit', 'mosaic', 'led', 'toy-bricks', 'circle-packing',
      'low-poly', 'stained-glass', 'triangles', 'engraved', 'wave-lines', 'voxel']
    /** Lines drawn across the cells: a cell between two lines shows nothing, whatever is kept. */
    const lines = ['spiral', 'flow-lines', 'concentric-rings', 'contour-map']
    /** Black beside a ramp of light, and one gray, which leaves only the dither to tell marks apart. */
    const photos = [
      { name: 'ramp', tone: (x: number) => Math.max(0, x - size * 0.4) / (size * 0.6), contrast: 0 },
      { name: 'even', tone: () => 0.5, contrast: -1 },
    ]
    const renderer = engine.createRenderer(effects.registry)
    const failed: string[] = []
    for (const { name, tone, contrast } of photos) {
      const image = new ImageData(size, size)
      for (let i = 0; i < size * size; i++) {
        const level = 255 * tone(i % size)
        image.data.set([level, level, level, 255], i * 4)
      }
      for (const { id } of effects.registry.styles) {
        const draw = (coverage: number) =>
          renderer.render({ image }, recipe(id, { intensity: { coverage, contrast } }), { size })
        const whole = await draw(1)
        const { columns, rows } = whole.cells
        // Marks spread evenly over cells smaller than this cannot be told apart in pixels.
        if (name === 'even' && (spread.includes(id) || size / columns < 4)) continue
        const bare = (await draw(0)).image.data
        /** The cells with a pixel that is not as in the picture without any mark. */
        const inked = ({ data }: ImageData) => {
          const cells = new Set<number>()
          for (let i = 0; i < data.length; i += 4) {
            if (![0, 1, 2].some((c) => Math.abs(data[i + c]! - bare[i + c]!) > 2)) continue
            const x = (i / 4) % size
            const y = Math.floor(i / 4 / size)
            cells.add(Math.floor(((y + 0.5) * rows) / size) * columns + Math.floor(((x + 0.5) * columns) / size))
          }
          return cells
        }
        const all = inked(whole.image)
        for (const coverage of [0.25, 0.5]) {
          const kept = inked((await draw(coverage)).image)
          const share = kept.size / all.size
          const fresh = [...kept].filter((cell) => !all.has(cell)).length
          if (all.size < 100 || (!lines.includes(id) && Math.abs(share - coverage) > 0.12) || fresh > all.size / 100) {
            failed.push(`${name} ${id} at ${coverage}: share ${share.toFixed(2)}, ${fresh} new of ${all.size}`)
          }
        }
      }
    }
    renderer.dispose()
    return failed
  })
  expect(failed).toEqual([])
})

test('a risograph drum inks only from the marks kept, however far it is printed off', async ({ page }) => {
  const { inside, near, past, whole } = await page.evaluate(async () => {
    const { effects, engine, recipe } = window.studio
    const image = new ImageData(600, 600)
    for (let i = 0; i < image.data.length; i += 4) image.data.set([60, 60, 60, 255], i)
    const risograph = effects.registry.styles.find((each) => each.id === 'risograph')!
    // Keeps the cells of the left half, so that each drum reads across one straight edge.
    const halved: typeof risograph = {
      ...risograph,
      cells: (context) => {
        const grid = risograph.cells(context)
        if (context.painter.intensity?.coverage === 1) return grid
        const strength = Float64Array.from(grid.coverage, (_, cell) => Number(cell % grid.columns < grid.columns / 2))
        grid.marks = { strength }
        engine.leaveOut(grid, 0.5)
        delete grid.marks
        return grid
      },
    }
    const draw = async (style: typeof risograph, coverage: number) => {
      const renderer = engine.createRenderer({ ...effects.registry, styles: [style] })
      const look = recipe('risograph', { params: { offset: 1, grain: 0 }, intensity: { coverage } })
      const { data } = (await renderer.render({ image }, look, { size: 600 })).image
      renderer.dispose()
      // A row of pixels through the middle, at a distance from the edge.
      return (x: number) => [...data.slice((300 * 600 + 300 + x) * 4, (300 * 600 + 300 + x) * 4 + 3)]
    }
    const all = await draw(risograph, 1)
    const half = await draw(halved, 0.5)
    // The drums are printed 4.8 pixels to each side.
    return { inside: half(-10), near: half(-3), past: half(2), whole: all(-10) }
  })
  const lightness = (color: number[]) => color.reduce((sum, channel) => sum + channel, 0)
  expect(inside).toEqual(whole)
  // Within that reach of the edge, one drum reads a mark left out and lays nothing.
  for (let c = 0; c < 3; c++) expect(Math.abs(near[c]! - past[c]!)).toBeLessThan(3)
  expect(lightness(near)).toBeGreaterThan(lightness(whole) + 30)
})
