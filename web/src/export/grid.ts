import { font, groundOf, isMerged, loadFont, type AnyRecipe, type Photo, type Renderer } from '../engine'
import { parseRecipe, registry } from '../effects'

export const gridStyles = ['ascii', 'dither', 'voxel', 'pixel', 'half-block', 'full-block']

/** Three tiles a row in two rows, each with its name below. */
const layout = { width: 4096, height: 2833, tile: 1280, left: 43, top: 38, across: 1365, down: 1417, label: 1301 }

/** One image with up to six styles of the same photo and look, in the order given. */
export async function renderGrid(
  renderer: Renderer,
  photo: Photo,
  recipe: AnyRecipe,
  styles: readonly string[] = gridStyles,
): Promise<ImageData> {
  if (isMerged(recipe)) throw new Error('A style grid shows one look, not a merged picture.')
  if (!styles.length || styles.length > 6) throw new Error('A grid holds from 1 to 6 styles.')
  const { width, height, tile } = layout
  const canvas = new OffscreenCanvas(width, height)
  const context = canvas.getContext('2d', { willReadFrequently: true })!
  context.fillStyle = '#F7F1FB'
  context.fillRect(0, 0, width, height)
  // The labels are in the usual font, whatever the recipe draws with.
  await loadFont()

  for (const [i, id] of styles.entries()) {
    const own = id === recipe.style.id
    const look = parseRecipe({ ...recipe, style: { id, ...(own && { params: recipe.style.params }) } })
    const { image } = await renderer.render(photo, look, { size: tile })
    const x = layout.left + (i % 3) * layout.across
    const y = layout.top + Math.floor(i / 3) * layout.down
    context.fillStyle = groundOf(look)
    context.fillRect(x, y, tile, tile)
    const bitmap = await createImageBitmap(image)
    context.drawImage(bitmap, x + Math.floor((tile - image.width) / 2), y + Math.floor((tile - image.height) / 2))
    bitmap.close()
    context.font = `700 46px "${font.family}"`
    context.textBaseline = 'top'
    context.fillStyle = '#2C0842'
    context.fillText(registry.styles.find((each) => each.id === look.style.id)!.label, x, y + layout.label)
  }
  return context.getImageData(0, 0, width, height)
}
