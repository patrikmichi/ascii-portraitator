import { drawAtlas, fitSize, font, resample, type Bitmap, type CellGrid, type Photo, type Recipe, type Renderer } from '../engine'
import { isTextStyle, type TextStyle } from './text'

export const postNotice = 'Post effects are not part of SVG.'

/** Glyph outlines of the bundled font that shapes are made from, in its units of 2048 an em. */
const units = 2048
const block = { left: -20, right: 1253, top: 1921, bottom: -512 }
const disc = { left: 6, right: 1227, top: 1148, bottom: -84 }
/** Font size the shapes are laid out at before they are scaled to their cells. */
const em = 100

const escape = (text: string) => text.replace(/[&<>]/g, (c) => (c === '&' ? '&amp;' : c === '<' ? '&lt;' : '&gt;'))
/** How far neighbors reach into each other, in pixels, so that no seam shows between them. */
const overlap = 0.35
const shades = ['░', '▒', '▓'] as const
type Tones = SvgInput['tones']

/**
 * How much of its cell each shade covers in the renderer. They become even tones, because systems
 * give their fine dots different weights as text, and in the atlas too.
 */
function measureShades(cellAspect: number): Tones {
  const { width, height, data } = drawAtlas(shades, cellAspect)
  const size = width * height
  const [light, medium, dark] = shades.map((_, layer) => {
    const pixels = data.subarray(layer * size, (layer + 1) * size)
    return pixels.reduce((sum, value) => sum + value, 0) / (255 * size)
  })
  return { '░': light!, '▒': medium!, '▓': dark! }
}

const round = (value: number) => Math.round(value * 1000) / 1000

/** How far to each side word fill repeats a letter of a color, in cells. */
function wordWeight([r, g, b]: Uint8Array, weight: number): number {
  const light = (0.2126 * r! + 0.7152 * g! + 0.0722 * b!) / 255
  return weight * Math.max(0, Math.min(1, (Math.abs(light - 0.5) - 0.1) * 2.5)) * 0.06
}

/** A text element whose glyph fills a box of the image. */
function shape(
  glyph: string,
  outline: typeof block,
  [x, y, width, height]: readonly [number, number, number, number],
  color: string,
  attributes = '',
): string {
  const scaleX = width / (((outline.right - outline.left) * em) / units)
  const scaleY = height / (((outline.top - outline.bottom) * em) / units)
  const left = x - ((outline.left * em) / units) * scaleX
  const baseline = y + ((outline.top * em) / units) * scaleY
  return `<text transform="matrix(${round(scaleX)} 0 0 ${round(scaleY)} ${round(left)} ${round(baseline)})" fill="${color}"${attributes}>${glyph}</text>`
}

export interface SvgInput {
  cells: CellGrid
  style: TextStyle
  /** `gap` of the block styles, `dot` of braille and the looks of the character styles. */
  params: Recipe['style']['params']
  width: number
  height: number
  /** How much of its cell each shade character covers, which are drawn as even tones. */
  tones: Readonly<Record<'░' | '▒' | '▓', number>>
  /** The bundled font, as base64. */
  fontData: string
  /** Color behind everything, left out for a transparent image. */
  background?: string
  /**
   * Photo behind the marks as a data URL, how far to blur it in pixels, and how far it reaches
   * beyond each side of the image, as a share of the image's side.
   */
  photo?: { href: string; blur: number; bleed: readonly [number, number] }
  /** Grayscale data URL over the whole image; the marks show where it is white. */
  mask?: string
}

/** The cell grid as SVG, each mark a text element in the embedded font. */
export function buildSvg(input: SvgInput): string {
  const { cells, style, params, width, height, tones, fontData, background, photo, mask } = input
  const { columns, rows, glyphs, index, coverage, colors } = cells
  const cellWidth = width / columns
  const cellHeight = height / rows
  const characters = !['half-block', 'full-block', 'braille'].includes(style)
  const glow = style === 'falling-code' && Number(params.glow) > 0
  // Ribbon wear as its average, since SVG has no speckle.
  const ink = style === 'typewriter' ? 1 - 0.22 * Number(params.wear) : 1
  const blocks: string[] = []
  const lines: string[][] = Array.from({ length: rows }, () => [])
  for (let cell = 0; cell < columns * rows; cell++) {
    if (!coverage[cell]) continue
    const marks = lines[Math.floor(cell / columns)]!
    const x = (cell % columns) * cellWidth
    const y = Math.floor(cell / columns) * cellHeight
    const color = `#${[...colors.subarray(cell * 3, cell * 3 + 3)].map((c) => c.toString(16).padStart(2, '0')).join('')}`
    if (characters) {
      const glyph = glyphs[index[cell]!]!
      if (glyph === ' ') continue
      const shade = glyph === '█' ? 1 : tones[glyph as keyof Tones]
      if (shade !== undefined) {
        // Tones that let the background through would show where they overlap.
        const out = shade === 1 ? overlap : 0
        const box = [x - out, y - out, cellWidth + 2 * out, cellHeight + 2 * out] as const
        // The group around the marks is set up for characters.
        const own = ` font-size="${em}" text-anchor="start"${shade < 1 ? ` fill-opacity="${round(shade)}"` : ''}`
        blocks.push(shape('█', block, box, color, own))
        continue
      }
      const text = (shift: number, attributes = '') =>
        `<text x="${round(x + cellWidth * (0.5 + shift))}" y="${round(y + cellHeight * font.baseline)}" fill="${color}"${attributes}>${escape(glyph)}</text>`
      if (glow) {
        const strength = (colors[(columns * rows + cell) * 3]! / 255) * Number(params.glow)
        marks.push(text(0, ` fill-opacity="${round(strength)}" filter="url(#glow)"`))
      }
      // Word fill draws strong tones heavier, as the letter a little to each side of itself.
      const shift = style === 'word-fill' ? wordWeight(colors.subarray(cell * 3, cell * 3 + 3), Number(params.weight)) : 0
      marks.push(text(0, ink < 1 ? ` fill-opacity="${round(ink)}"` : ''))
      if (shift > 0) marks.push(text(-shift), text(shift))
    } else if (style === 'braille') {
      if (!index[cell]) continue
      const radius = (params.dot as number) * Math.min(cellWidth, cellHeight)
      const box = [x + cellWidth / 2 - radius, y + cellHeight / 2 - radius, radius * 2, radius * 2] as const
      marks.push(shape('●', disc, box, color))
    } else {
      const inset = (Math.min(cellWidth, cellHeight) * (params.gap as number)) / 2 || -overlap
      marks.push(shape('█', block, [x + inset, y + inset, cellWidth - 2 * inset, cellHeight - 2 * inset], color))
    }
  }

  const image = (href: string, [left, top]: readonly [number, number] = [0, 0], extra = '') =>
    `<image href="${href}" x="${round(-left * width)}" y="${round(-top * height)}" width="${round(width * (1 + 2 * left))}" height="${round(height * (1 + 2 * top))}" preserveAspectRatio="none"${extra}/>`
  // Tall characters end at their row, as they do in the renderer's atlas.
  const content = lines.map((marks, row) =>
    characters && marks.length ? `<g clip-path="url(#row${row})">\n${marks.join('\n')}\n</g>` : marks.join('\n'),
  )
  const clips = lines.map((marks, row) =>
    characters && marks.length
      ? `<clipPath id="row${row}"><path d="M0 ${round(row * cellHeight)}H${width}V${round((row + 1) * cellHeight)}H0z"/></clipPath>`
      : '',
  )
  const size = characters ? cellWidth / font.advance : em
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
<desc>${postNotice}</desc>
<style>@font-face{font-family:'${font.family}';font-weight:700;src:url(data:font/ttf;base64,${fontData}) format('truetype')}text{font-family:'${font.family}';font-weight:700;white-space:pre;text-rendering:geometricPrecision}</style>
${background ? `<rect width="${width}" height="${height}" fill="${background}"/>` : ''}
${glow ? `<filter id="glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${round(cellWidth * 0.11)}"/></filter>` : ''}
${photo?.blur ? `<filter id="blur" color-interpolation-filters="sRGB"><feGaussianBlur stdDeviation="${round(photo.blur)}"/></filter>` : ''}
${photo ? image(photo.href, photo.bleed, photo.blur ? ' filter="url(#blur)"' : '') : ''}
${clips.join('')}
${mask ? `<mask id="subject" maskUnits="userSpaceOnUse" x="0" y="0" width="${width}" height="${height}">${image(mask)}</mask>` : ''}
<g font-size="${round(size)}"${characters ? ' text-anchor="middle"' : ''}${mask ? ' mask="url(#subject)"' : ''}>
${[...blocks, ...content].filter(Boolean).join('\n')}
</g>
</svg>
`
}

function base64(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(binary)
}

/** Longest edge of the photo or mask embedded in an SVG. */
const embedded = 2048
/** Longest edge of the copy behind a blurred backdrop, and its blur in those pixels, as the renderer draws it. */
const blurredSize = 96
const blurredSigma = 2.45
/** Pixels of that copy repeated around it, so that the blur does not fade at the border. */
const blurredBleed = 8

async function dataUrl(pixels: Bitmap): Promise<string> {
  const canvas = new OffscreenCanvas(pixels.width, pixels.height)
  canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(pixels.data), pixels.width, pixels.height), 0, 0)
  const blob = await canvas.convertToBlob()
  return `data:image/png;base64,${base64(new Uint8Array(await blob.arrayBuffer()))}`
}

/** The image with its border pixels repeated outwards. */
function extended({ width, height, data }: Bitmap, by: number): Bitmap {
  const out = { width: width + 2 * by, height: height + 2 * by, data: new Uint8ClampedArray(0) }
  out.data = new Uint8ClampedArray(out.width * out.height * 4)
  for (let y = 0; y < out.height; y++) {
    for (let x = 0; x < out.width; x++) {
      const at = Math.max(0, Math.min(height - 1, y - by)) * width + Math.max(0, Math.min(width - 1, x - by))
      out.data.set(data.subarray(at * 4, at * 4 + 4), (y * out.width + x) * 4)
    }
  }
  return out
}

/** Where the subject is in the crop, white on black. */
function subjectMask({ image, mask }: Photo, crop: NonNullable<Photo['crop']>, width: number, height: number): Bitmap {
  const data = new Uint8ClampedArray(image.data)
  if (mask) for (let i = 0; i < mask.data.length; i++) data[i * 4 + 3] = (data[i * 4 + 3]! * mask.data[i]!) / 255
  const scaled = resample({ width: image.width, height: image.height, data }, width, height, crop)
  for (let i = 0; i < scaled.data.length; i += 4) {
    scaled.data.fill(scaled.data[i + 3]!, i, i + 3)
    scaled.data[i + 3] = 255
  }
  return scaled
}

export interface Svg {
  svg: string
  /** Post effects of the recipe that the SVG does not have. */
  omitted: string[]
  /** What to tell the person exporting, when something was left out. */
  notice?: string
}

export async function toSvg(renderer: Renderer, photo: Photo, recipe: Recipe, { size }: { size: number }): Promise<Svg> {
  const style = recipe.style.id
  if (!isTextStyle(style, recipe.style.params)) throw new Error(`This ${style} look has no SVG form.`)
  const cells = await renderer.cells(photo, recipe)
  const crop = photo.crop ?? { x: 0, y: 0, width: photo.image.width, height: photo.image.height }
  const { width, height } = fitSize(crop, size)
  const response = await fetch(import.meta.env.BASE_URL + font.file)
  if (!response.ok) throw new Error(`The font could not be loaded: ${response.status}`)

  const { backdrop } = recipe
  // Scaled by the viewer from the photo's own pixels, as the renderer does.
  const native = fitSize(crop, Math.min(embedded, Math.round(Math.max(crop.width, crop.height))))
  const copy = (longest: number) => {
    const small = fitSize(crop, longest)
    return resample(photo.image, small.width, small.height, crop)
  }
  let behind: SvgInput['photo']
  if (backdrop === 'original') {
    behind = { href: await dataUrl(copy(Math.max(native.width, native.height))), blur: 0, bleed: [0, 0] }
  } else if (backdrop === 'blurred') {
    const small = copy(blurredSize)
    behind = {
      href: await dataUrl(extended(small, blurredBleed)),
      blur: (blurredSigma * Math.max(width, height)) / blurredSize,
      bleed: [blurredBleed / small.width, blurredBleed / small.height],
    }
  }

  const omitted = recipe.post.map((step) => step.id)
  return {
    svg: buildSvg({
      cells,
      style,
      params: recipe.style.params,
      width,
      height,
      tones: measureShades((height * cells.columns) / (width * cells.rows)),
      fontData: base64(new Uint8Array(await response.arrayBuffer())),
      ...(backdrop !== 'transparent' && { background: recipe.color.background }),
      ...(behind && { photo: behind }),
      ...(backdrop === 'transparent' && { mask: await dataUrl(subjectMask(photo, crop, native.width, native.height)) }),
    }),
    omitted,
    ...(omitted.length && { notice: postNotice }),
  }
}
