import { expect, test } from '@playwright/test'
import { open, save } from '../rendering/support'

const names = ['crew', 'curls', 'dark-on-dark', 'doorway', 'fair', 'grey-studio', 'loose-hair', 'overcast', 'studio-suit', 'white-beard']

test.beforeEach(({ page }) => open(page))

for (const name of names) {
  test(`face detail raises the contrast of neighboring cells around the eyes and mouth, ${name}`, async ({ page }) => {
    const result = await page.evaluate(async (name) => {
      const { effects, engine, detectFaces, recipe, cellColors, decode, png, row } = window.studio
      const renderer = engine.createRenderer(effects.registry)
      const image = await decode(await (await fetch(`/tests/portraits/${name}.jpg`)).blob())
      const faces = await detectFaces(image, new AbortController().signal)
      const photo = { image, faces }
      const measured: Record<string, number[]> = {}
      const drawn: ImageData[] = []
      for (const style of ['ascii', 'edge-ascii', 'full-block']) {
        for (const faceDetail of [0, 0.5]) {
          const look = recipe(style, { faceDetail, adjust: { auto: true } })
          const { image: out, cells } = await renderer.render(photo, look, { size: 1400 })
          if (style !== 'full-block') drawn.push(out)
          const { columns, rows } = cells
          const colors = cellColors(out, columns, rows).data
          const light = (cell: number) => engine.luma([colors[cell * 4]!, colors[cell * 4 + 1]!, colors[cell * 4 + 2]!])
          const scale = out.width / image.width
          /** Which eye or mouth a cell is in, if any. */
          const area = (column: number, row: number) => {
            const x = ((column + 0.5) * out.width) / columns / scale
            const y = ((row + 0.5) * out.height) / rows / scale
            for (const [f, { eyes, mouth }] of faces.entries()) {
              const apart = Math.hypot(eyes[1].x - eyes[0].x, eyes[1].y - eyes[0].y)
              const parts = [...eyes.map((at) => ({ at, rx: 0.34, ry: 0.22 })), { at: mouth, rx: 0.52, ry: 0.28 }]
              const found = parts.findIndex(({ at, rx, ry }) => Math.hypot((x - at.x) / (rx * apart), (y - at.y) / (ry * apart)) <= 1.2)
              if (found >= 0) return f * 3 + found
            }
            return -1
          }
          let sum = 0
          let pairs = 0
          for (let row = 0; row < rows; row++) {
            for (let column = 0; column < columns; column++) {
              const here = area(column, row)
              if (here < 0) continue
              for (const [dx, dy] of [[1, 0], [0, 1]] as const) {
                if (column + dx >= columns || row + dy >= rows || area(column + dx, row + dy) !== here) continue
                sum += Math.abs(light(row * columns + column) - light((row + dy) * columns + column + dx))
                pairs++
              }
            }
          }
          ;(measured[style] ??= []).push((255 * sum) / pairs)
        }
      }
      const colored = await renderer.render(photo, recipe('ascii', { color: { mode: 'photo' }, adjust: { auto: true } }), { size: 1400 })
      return { faces: faces.length, measured, sheet: await png(row([...drawn, colored.image], 900)) }
    }, name)
    save(`portraits/${name}.png`, result.sheet)
    const numbers = Object.entries(result.measured).map(([style, [off, on]]) => `${style} ${off!.toFixed(2)} -> ${on!.toFixed(2)}`)
    console.log(`face detail ${name} (${result.faces} faces): ${numbers.join(', ')}`)
    // ASCII and full blocks show tone in each cell. Edge ASCII turns detail into contour lines, which
    // look alike from cell to cell, so its numbers are only listed.
    for (const style of ['ascii', 'full-block']) {
      const [off, on] = result.measured[style]!
      expect.soft(on, style).toBeGreaterThan(off!)
    }
  })
}

test('a photo without a face, or a face detail of 0, renders as without faces', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { effects, engine, detectFaces, recipe, compare, decode } = window.studio
    const renderer = engine.createRenderer(effects.registry)
    const portrait = await decode(await (await fetch('/tests/portraits/grey-studio.jpg')).blob())
    const faces = await detectFaces(portrait, new AbortController().signal)
    // A corner of the studio wall, which has no face.
    const wall = new ImageData(400, 500)
    for (let y = 0; y < wall.height; y++) {
      wall.data.set(portrait.data.subarray(y * portrait.width * 4, (y * portrait.width + wall.width) * 4), y * wall.width * 4)
    }
    const none = await detectFaces(wall, new AbortController().signal)
    const differing: string[] = []
    for (const { id } of effects.registry.styles) {
      const draw = async (photo: Parameters<typeof renderer.render>[0], faceDetail: number) =>
        (await renderer.render(photo, recipe(id, { faceDetail }), { size: 500 })).image
      const without = compare(await draw({ image: wall, faces: none }, 0.5), await draw({ image: wall }, 0)).differing
      const off = compare(await draw({ image: portrait, faces }, 0), await draw({ image: portrait }, 0.5)).differing
      if (without || off) differing.push(id)
    }
    return { faces: faces.length, none: none.length, differing }
  })
  expect(result).toEqual({ faces: 1, none: 0, differing: [] })
})

test('face detail reaches every style, stays at the face in a crop, and redraws when it changes', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { effects, engine, detectFaces, recipe, compare, decode } = window.studio
    const renderer = engine.createRenderer(effects.registry)
    const image = await decode(await (await fetch('/tests/portraits/grey-studio.jpg')).blob())
    const faces = await detectFaces(image, new AbortController().signal)
    const { box } = faces[0]!
    // A zoomed crop with the face off its middle.
    const crop = { x: box.x - box.width * 1.5, y: box.y - box.height * 0.5, width: box.width * 3, height: box.height * 3 }
    const photo = { image, faces, crop }
    const unchanged: string[] = []
    for (const { id } of effects.registry.styles) {
      // One photo object for both, so that only the setting differs.
      const off = await renderer.render(photo, recipe(id, { faceDetail: 0 }), { size: 600 })
      const on = await renderer.render(photo, recipe(id, { faceDetail: 1 }), { size: 600 })
      if (!compare(off.image, on.image).differing) unchanged.push(id)
    }
    const look = (faceDetail: number) => recipe('full-block', { faceDetail, params: { columns: 200 } })
    const off = (await renderer.render(photo, look(0), { size: 600 })).image
    const on = (await renderer.render(photo, look(1), { size: 600 })).image
    const scale = off.width / crop.width
    let inside = 0
    let outside = 0
    for (let y = 0; y < off.height; y++) {
      for (let x = 0; x < off.width; x++) {
        const at = (y * off.width + x) * 4
        if (Math.max(...[0, 1, 2].map((c) => Math.abs(off.data[at + c]! - on.data[at + c]!))) <= 16) continue
        const dx = (x / scale + crop.x - box.x - box.width / 2) / box.width
        const dy = (y / scale + crop.y - box.y - box.height / 2) / box.height
        if (Math.max(Math.abs(dx), Math.abs(dy)) <= 1) inside++
        else outside++
      }
    }
    return { unchanged, inside, outside }
  })
  console.log(`face detail in a crop: ${result.inside} pixels changed at the face, ${result.outside} elsewhere`)
  expect(result.unchanged).toEqual([])
  expect(result.inside).toBeGreaterThan(1000)
  expect(result.outside).toBeLessThan(result.inside / 20)
})

test('automatic exposure keeps the hue of skin', async ({ page }) => {
  const shifts = await page.evaluate(async () => {
    const { effects, engine, detectFaces, recipe, decode } = window.studio
    const renderer = engine.createRenderer(effects.registry)
    /** The hue in degrees, or nothing for a color too gray to have a clear one. */
    const hue = ([r, g, b]: readonly number[]) => {
      const most = Math.max(r!, g!, b!)
      const chroma = most - Math.min(r!, g!, b!)
      if (chroma < 24) return undefined
      const sixth = most === r ? (g! - b!) / chroma : most === g ? 2 + (b! - r!) / chroma : 4 + (r! - g!) / chroma
      return sixth * 60
    }
    const shifts: Record<string, { cells: number; mean: number }> = {}
    for (const name of ['crew', 'dark-on-dark', 'fair']) {
      const image = await decode(await (await fetch(`/tests/portraits/${name}.jpg`)).blob())
      const [face] = await detectFaces(image, new AbortController().signal)
      const photo = { image, crop: face!.box }
      const draw = async (auto: boolean) =>
        (await renderer.cells(photo, recipe('full-block', { params: { columns: 60 }, color: { mode: 'photo' }, adjust: { auto } }))).colors
      const [before, after] = [await draw(false), await draw(true)]
      const turned: number[] = []
      for (let i = 0; i < before.length; i += 3) {
        const [from, to] = [hue([...before.slice(i, i + 3)]), hue([...after.slice(i, i + 3)])]
        if (from !== undefined && to !== undefined) turned.push(Math.abs(((to - from + 540) % 360) - 180))
      }
      shifts[name] = { cells: turned.length, mean: turned.reduce((sum, each) => sum + each, 0) / turned.length }
    }
    return shifts
  })
  console.log(`hue shift of automatic exposure in degrees: ${JSON.stringify(shifts)}`)
  for (const [name, { cells, mean }] of Object.entries(shifts)) {
    expect.soft(cells, name).toBeGreaterThan(100)
    expect.soft(mean, name).toBeLessThan(4)
  }
})
