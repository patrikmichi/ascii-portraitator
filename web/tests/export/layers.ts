/** How far an SVG with layer settings is from the PNG of the same recipe, drawn in the browser. */
import type {} from '../rendering/harness'

const size = 600

export async function rasterized(svg: string, width: number, height: number): Promise<ImageData> {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
  const image = new Image()
  image.src = url
  await image.decode()
  URL.revokeObjectURL(url)
  const context = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })!
  context.drawImage(image, 0, 0, width, height)
  return context.getImageData(0, 0, width, height)
}

const variants: [string, Record<string, unknown>][] = [
  ['usual', {}],
  ...['multiply', 'screen', 'overlay', 'soft-light', 'color-dodge', 'difference'].map(
    (blend): [string, Record<string, unknown>] => [blend, { blend }],
  ),
  ['style opacity 0.5', { styleOpacity: 0.5 }],
  ['backdrop opacity 0.5', { backdropOpacity: 0.5 }],
  ['softness 0.25', { backdropSoftness: 0.25 }],
  ['softness 4', { backdropSoftness: 4 }],
]

/**
 * For each variant, the mean difference per channel, 0 to 255, over cells of a few pixels: of the
 * SVG from its PNG, and of that PNG from the one without the setting.
 */
export async function svgDifferences(style: string, backdrop: 'original' | 'blurred') {
  const { effects, engine, output, portrait, recipe, compare, cellColors } = window.studio
  const renderer = engine.createRenderer(effects.registry)
  const photo = portrait()
  const results: { variant: string; svg: number; effect: number }[] = []
  let usual: ImageData | undefined
  for (const [variant, changes] of variants) {
    // Cells large enough that a system's heavier strokes for small text do not decide the comparison.
    const look = recipe(style, { params: { columns: 40 }, backdrop, color: { mode: 'photo' }, ...changes })
    const png = (await renderer.render(photo, look, { size })).image
    const { svg } = await output.toSvg(renderer, photo, look, { size })
    const drawn = await rasterized(svg, png.width, png.height)
    const apart = (a: ImageData, b: ImageData) => compare(cellColors(a, 120, 150), cellColors(b, 120, 150)).mean
    results.push({ variant, svg: apart(drawn, png), effect: apart(png, (usual ??= png)) })
  }
  renderer.dispose()
  return results
}
