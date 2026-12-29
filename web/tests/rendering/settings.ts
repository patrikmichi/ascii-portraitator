/** What the layer settings and the style settings added to it must do, drawn in the browser. */
import type {} from './harness'

/** Settings of each style that are checked, with the values that are compared with its default. */
export const styleSettings = {
  voxel: { topShade: [0.4, 1.6], lightShade: [0.4, 1.6], darkShade: [0.4, 1.6], outline: [0.5, 1], flipLight: [true] },
  'half-block': { flat: [0.5, 1] },
  'full-block': { flat: [0.5, 1] },
  braille: { fill: [-0.4, 0.4] },
  'circle-packing': { dome: [0, 3] },
  'cmyk-halftone': { black: [0, 0.5] },
  'flow-lines': { wash: [0.5, 1] },
  scanlines: { wash: [0.5, 1] },
  spiral: { center: [0.15, 0.85] },
  halftone: { shape: ['square', 'diamond', 'bar'] },
  'hex-mosaic': { bevel: [0.5, 1] },
  knit: { twist: [0, 5] },
  pixel: { mark: [0.5, 1.25] },
  'poster-ink': { outlines: [0.5, 1] },
  'toy-bricks': { stud: [0.5, 1.4] },
} as const satisfies Record<string, Record<string, readonly (number | string | boolean)[]>>

const size = 600

function setup() {
  const { effects, engine, portrait, recipe, compare } = window.studio
  const renderer = engine.createRenderer(effects.registry)
  const photo = portrait()
  const draw = async (style: string, changes: Record<string, unknown> = {}, tileSize?: number) =>
    (await renderer.render(photo, recipe(style, changes), { size, tileSize })).image
  return { renderer, draw, compare }
}

/**
 * For each value of each setting of a style: how many pixels differ from the default's and from
 * the value before, and how many differ between tiles and one piece.
 */
export async function styleChanges(style: keyof typeof styleSettings) {
  const { renderer, draw, compare } = setup()
  const plain = await draw(style)
  const results: { setting: string; changed: number; stepped: number; tiled: number; image: ImageData }[] = []
  for (const [id, values] of Object.entries(styleSettings[style])) {
    let before = plain
    for (const value of values) {
      const changes = { params: { [id]: value } }
      const image = await draw(style, changes)
      results.push({
        setting: `${id}=${value}`,
        changed: compare(plain, image).differing,
        stepped: compare(before, image).differing,
        tiled: compare(image, await draw(style, changes, 256)).differing,
        image,
      })
      before = image
    }
  }
  renderer.dispose()
  return results
}

/** Each check of the layer settings, as a name and the number of differing pixels. */
export async function layerChanges() {
  const { effects, engine } = window.studio
  const { renderer, draw, compare } = setup()
  const differing = (a: ImageData, b: ImageData) => compare(a, b).differing
  /** Must be 0. */
  const same: Record<string, number> = {}
  /** Must not be 0. */
  const changed: Record<string, number> = {}
  const style = 'halftone'
  const color = { mode: 'photo' }

  for (const backdrop of engine.backdrops) {
    // Screen and difference leave a style over black as it is, which the default color is.
    const base = { backdrop, color, backdropColor: '#336699' }
    const plain = await draw(style, base)
    same[`${backdrop}: the defaults written out`] = differing(
      plain,
      await draw(style, { ...base, backdropSoftness: 1, backdropOpacity: 1, styleOpacity: 1, blend: 'normal' }),
    )
    const faded = { ...base, styleOpacity: 0.4 }
    changed[`${backdrop}: style opacity`] = differing(plain, await draw(style, faded))
    same[`${backdrop}: style opacity in tiles`] = differing(await draw(style, faded), await draw(style, faded, 256))
    for (const blend of engine.blends.slice(1)) {
      const mixed = { ...base, blend }
      const image = await draw(style, mixed)
      if (backdrop === 'transparent') same[`${backdrop}: ${blend} is ignored`] = differing(plain, image)
      else {
        changed[`${backdrop}: ${blend}`] = differing(plain, image)
        same[`${backdrop}: ${blend} in tiles`] = differing(image, await draw(style, mixed, 256))
      }
    }
    for (const [name, changes] of [
      ['opacity', { backdropOpacity: 0.4 }],
      ['softness up', { backdropSoftness: 4 }],
      ['softness down', { backdropSoftness: 0.25 }],
    ] as const) {
      const image = await draw(style, { ...base, ...changes })
      // Without its picture, the picture backdrop is the look's color.
      const applies =
        name === 'opacity' ? !['palette', 'transparent', 'picture'].includes(backdrop) : backdrop === 'blurred'
      if (applies) {
        changed[`${backdrop}: ${name}`] = differing(plain, image)
        same[`${backdrop}: ${name} in tiles`] = differing(image, await draw(style, { ...base, ...changes }, 256))
      } else same[`${backdrop}: ${name} is ignored`] = differing(plain, image)
    }
  }

  // Effects come after the mix, read its result, and keep their tiles.
  const post = effects.registry.post.filter((each) => ['bloom', 'duotone'].includes(each.id)).map(({ id }) => ({ id }))
  const after = { backdrop: 'original', color, post }
  const mixed = { ...after, blend: 'multiply' }
  changed['effects after a blend'] = differing(await draw(style, after), await draw(style, mixed))
  same['effects after a blend in tiles'] = differing(await draw(style, mixed), await draw(style, mixed, 256))
  // A solid style hides the backdrop behind its marks until it is faded or mixed with it.
  const solid = { backdrop: 'original', color }
  for (const mixing of [{ styleOpacity: 0.5 }, { blend: 'multiply' }]) {
    changed[`solid style, ${Object.keys(mixing)[0]}`] = differing(
      await draw('poster-ink', solid),
      await draw('poster-ink', { ...solid, ...mixing }),
    )
  }

  renderer.dispose()
  return { same, changed }
}

/**
 * Draws bricks of one color with the largest studs, and looks just past every seam inside a
 * brick, where the shadow of the stud before reaches. Gives the number of those seams, and how
 * many of them are not darkened.
 */
export async function shadowAcrossSeams(registry = window.studio.effects.registry) {
  const { engine, recipe } = window.studio
  const renderer = engine.createRenderer(registry)
  const data = new Uint8ClampedArray(120 * 150 * 4).map((_, i) => (i % 4 === 3 ? 255 : 180))
  const photo = { image: { width: 120, height: 150, data } }
  const look = recipe('toy-bricks', { params: { columns: 24, stud: 1.4, relief: 1 }, color: { mode: 'photo' } })
  // Cells of 30 pixels.
  const { image, cells } = await renderer.render(photo, look, { size: 900 })
  const cell = image.width / cells.columns
  const at = (x: number, y: number) => image.data[(y * image.width + x) * 4]!
  let seams = 0
  let cut = 0
  for (let i = 0; i < cells.index.length; i++) {
    if (!(cells.index[i]! & 1)) continue
    const x = (i % cells.columns) * cell
    const y = Math.floor(i / cells.columns) * cell
    seams++
    // Compared with a place in the same column of pixels that no shadow reaches.
    if (at(x, y + cell * 0.6) > at(x, y + cell * 0.2) * 0.9) cut++
  }
  renderer.dispose()
  return { seams, cut }
}
