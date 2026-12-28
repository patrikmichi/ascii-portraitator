import {
  drawAtlas,
  fitSize,
  font,
  fontById,
  resample,
  type Bitmap,
  type Blend,
  type CellGrid,
  type Font,
  type Photo,
  type Recipe,
  type Renderer,
  turnedPhoto,
  gradientLine,
  missingPicture,
  pictureSize,
  softened,
  type Gradient,
} from '../engine'
import { isTextStyle, type TextStyle } from './text'

export const postNotice = 'Post effects are not part of SVG.'

/** Where the outline of the disc lies in the first font, which braille is drawn with, in ems. */
const disc = { left: 6 / 2048, right: 1227 / 2048, top: 1148 / 2048, bottom: -84 / 2048 }
/** Styles drawn with shapes and not with characters, which are always those of the first font. */
const shaped = ['half-block', 'full-block', 'braille']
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
function measureShades(cellAspect: number, face: Font): Tones {
  const { width, height, data } = drawAtlas(shades, cellAspect, face)
  const size = width * height
  const [light, medium, dark] = shades.map((_, layer) => {
    const pixels = data.subarray(layer * size, (layer + 1) * size)
    return pixels.reduce((sum, value) => sum + value, 0) / (255 * size)
  })
  return { '░': light!, '▒': medium!, '▓': dark! }
}

const round = (value: number) => Math.round(value * 1000) / 1000

/** How far to each side word fill repeats a letter of a tone from 0 to 255, in cells. */
const wordWeight = (tone: number, weight: number): number =>
  weight * Math.max(0, Math.min(1, (tone / 255 - 0.6) * 2.5)) * 0.06

/** A text element whose glyph fills a box of the image. */
function shape(
  glyph: string,
  outline: Font['block'],
  [x, y, width, height]: readonly [number, number, number, number],
  color: string,
  attributes = '',
): string {
  const scaleX = width / ((outline.right - outline.left) * em)
  const scaleY = height / ((outline.top - outline.bottom) * em)
  const left = x - outline.left * em * scaleX
  const baseline = y + outline.top * em * scaleY
  return `<text transform="matrix(${round(scaleX)} 0 0 ${round(scaleY)} ${round(left)} ${round(baseline)})" fill="${color}"${attributes}>${glyph}</text>`
}

export interface SvgInput {
  /** A color or gradient over the background color. */
  fill?: { paint: string | Gradient; opacity: number }
  picture?: { href: string; size: { width: number; height: number }; opacity: number }
  cells: CellGrid
  style: TextStyle
  /** `gap` of the block styles, `dot` of braille and the looks of the character styles. */
  params: Recipe['style']['params']
  width: number
  height: number
  /** How much of its cell each shade character covers, which are drawn as even tones. */
  tones: Readonly<Record<'░' | '▒' | '▓', number>>
  /** The font the characters are in, the first one by default. */
  face?: Font
  /** That font's file, as base64. */
  fontData: string
  /** Color behind everything, left out for a transparent image. */
  background?: string
  /**
   * Photo behind the marks as a data URL, how far to blur it in pixels, how far it reaches
   * beyond each side of the image, as a share of the image's side, and how much of the
   * background it covers.
   */
  photo?: { href: string; blur: number; bleed: readonly [number, number]; opacity?: number }
  /** How much of the marks covers what is behind them, 1 by default. */
  opacity?: number
  /** How the marks mix with what is behind them. */
  blend?: Blend
  /** Grayscale data URL over the whole image; the marks show where it is white. */
  mask?: string
}

/** A color or a gradient over the background color. */
function filled({ paint, opacity }: NonNullable<SvgInput['fill']>, width: number, height: number): string {
  const rect = (color: string) =>
    `<rect width="${width}" height="${height}" fill="${color}"${opacity < 1 ? ` opacity="${round(opacity)}"` : ''}/>`
  if (typeof paint === 'string') return rect(paint)
  const [x1, y1, x2, y2] = gradientLine(paint, width, height).map(round)
  const stops = `<stop offset="0" stop-color="${paint.from}"/><stop offset="1" stop-color="${paint.to}"/>`
  const units = 'id="backdrop" gradientUnits="userSpaceOnUse"'
  const gradient =
    paint.shape === 'radial'
      ? `<radialGradient ${units} cx="${x1}" cy="${y1}" r="${round(Math.hypot(width, height) / 2)}">${stops}</radialGradient>`
      : `<linearGradient ${units} x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}">${stops}</linearGradient>`
  return gradient + rect('url(#backdrop)')
}

/** The user's picture, centered. */
function placed({ href, size, opacity }: NonNullable<SvgInput['picture']>, width: number, height: number): string {
  const box = `x="${round((width - size.width) / 2)}" y="${round((height - size.height) / 2)}" width="${round(size.width)}" height="${round(size.height)}"`
  return `<image href="${href}" ${box} preserveAspectRatio="none"${opacity < 1 ? ` opacity="${round(opacity)}"` : ''}/>`
}

/** The cell grid as SVG, each mark a text element in the embedded font. */
export function buildSvg(input: SvgInput): string {
  const { cells, style, params, width, height, tones, face = font, fontData, background, photo, mask, fill } = input
  const { opacity = 1, blend = 'normal' } = input
  // A group is drawn as one layer before it is faded or mixed, as the renderer's is.
  const layer = `${opacity < 1 ? ` opacity="${round(opacity)}"` : ''}${blend !== 'normal' ? ` style="mix-blend-mode:${blend}"` : ''}`
  const covers = photo?.opacity !== undefined && photo.opacity < 1 ? ` opacity="${round(photo.opacity)}"` : ''
  const { columns, rows, glyphs, index, coverage, colors } = cells
  const cellWidth = width / columns
  const cellHeight = height / rows
  const characters = !shaped.includes(style)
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
        blocks.push(shape('█', face.block, box, color, own))
        continue
      }
      const text = (shift: number, attributes = '') =>
        `<text x="${round(x + cellWidth * (0.5 + shift))}" y="${round(y + cellHeight * face.baseline)}" fill="${color}"${attributes}>${escape(glyph)}</text>`
      if (glow) {
        const strength = (colors[(columns * rows + cell) * 3]! / 255) * Number(params.glow)
        marks.push(text(0, ` fill-opacity="${round(strength)}" filter="url(#glow)"`))
      }
      // Word fill draws strong tones heavier, as the letter a little to each side of itself.
      const shift = style === 'word-fill' ? wordWeight(colors[(columns * rows + cell) * 3]!, Number(params.weight)) : 0
      marks.push(text(0, ink < 1 ? ` fill-opacity="${round(ink)}"` : ''))
      if (shift > 0) marks.push(text(-shift), text(shift))
    } else if (style === 'braille') {
      if (!index[cell]) continue
      const radius = (params.dot as number) * Math.min(cellWidth, cellHeight)
      const box = [x + cellWidth / 2 - radius, y + cellHeight / 2 - radius, radius * 2, radius * 2] as const
      marks.push(shape('●', disc, box, color))
    } else {
      const inset = (Math.min(cellWidth, cellHeight) * (params.gap as number)) / 2 || -overlap
      marks.push(shape('█', face.block, [x + inset, y + inset, cellWidth - 2 * inset, cellHeight - 2 * inset], color))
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
  const [type, format] = face.file.endsWith('.otf') ? ['otf', 'opentype'] : ['ttf', 'truetype']
  const size = characters ? cellWidth / face.advance : em
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
<desc>${postNotice}</desc>
<style>@font-face{font-family:'${face.family}';font-weight:700;src:url(data:font/${type};base64,${fontData}) format('${format}')}text{font-family:'${face.family}';font-weight:700;white-space:pre;text-rendering:geometricPrecision}</style>
${background ? `<rect width="${width}" height="${height}" fill="${background}"/>` : ''}
${fill ? filled(fill, width, height) : ''}
${glow ? `<filter id="glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${round(cellWidth * 0.11)}"/></filter>` : ''}
${photo?.blur ? `<filter id="blur" color-interpolation-filters="sRGB"><feGaussianBlur stdDeviation="${round(photo.blur)}"/></filter>` : ''}
${input.picture ? placed(input.picture, width, height) : ''}
${photo ? image(photo.href, photo.bleed, `${photo.blur ? ' filter="url(#blur)"' : ''}${covers}`) : ''}
${clips.join('')}
${mask ? `<mask id="subject" maskUnits="userSpaceOnUse" x="0" y="0" width="${width}" height="${height}">${image(mask)}</mask>` : ''}
<g font-size="${round(size)}"${characters ? ' text-anchor="middle"' : ''}${mask ? ' mask="url(#subject)"' : ''}${layer}>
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
/**
 * Longest edge of the copy behind a blurred backdrop at the usual softness, and its blur in that
 * copy's pixels, as the renderer draws it.
 */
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

function unpremultiplied({ width, height, data }: Bitmap): Bitmap {
  const out = new Uint8ClampedArray(data)
  for (let i = 0; i < out.length; i += 4) {
    const alpha = out[i + 3]!
    for (let c = 0; c < 3; c++) out[i + c] = alpha ? (out[i + c]! * 255) / alpha : 0
  }
  return { width, height, data: out }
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

export async function toSvg(renderer: Renderer, given: Photo, recipe: Recipe, { size }: { size: number }): Promise<Svg> {
  const photo = turnedPhoto(given)
  const look = renderer.parse(recipe)
  const { id: style, params } = look.style
  if (!isTextStyle(style, params)) throw new Error(`This ${style} look has no SVG form.`)
  const cells = await renderer.cells(photo, look)
  const crop = photo.crop ?? { x: 0, y: 0, width: photo.image.width, height: photo.image.height }
  const { width, height } = fitSize(crop, size)
  const face = shaped.includes(style) ? font : fontById(look.font)
  const response = await fetch(import.meta.env.BASE_URL + face.file)
  if (!response.ok) throw new Error(`The font could not be loaded: ${response.status}`)

  const { backdrop, backdropSoftness, backdropOpacity, styleOpacity, blend } = look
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
    const longest = Math.round(blurredSize / backdropSoftness)
    const small = copy(longest)
    behind = {
      href: await dataUrl(extended(small, blurredBleed)),
      blur: (blurredSigma * Math.max(width, height)) / longest,
      bleed: [blurredBleed / small.width, blurredBleed / small.height],
    }
  }
  if (behind) behind.opacity = backdropOpacity

  const { backdropColor, backdropGradient, backdropPicture } = look
  let fill: SvgInput['fill']
  if (backdrop === 'color') fill = { paint: backdropColor, opacity: backdropOpacity }
  if (backdrop === 'gradient') fill = { paint: backdropGradient, opacity: backdropOpacity }
  let picture: SvgInput['picture']
  const missing = missingPicture(photo, look)
  if (backdrop === 'picture' && photo.picture) {
    const { fit, softness } = backdropPicture
    const longest = Math.max(photo.picture.width, photo.picture.height)
    const small = fitSize(photo.picture, Math.min(embedded, longest))
    const copy = softness
      ? unpremultiplied(softened(photo.picture, softness))
      : resample(photo.picture, small.width, small.height)
    picture = {
      href: await dataUrl(copy),
      size: pictureSize(photo.picture, fit, width, height),
      opacity: backdropOpacity,
    }
  }

  const omitted = look.post.map((step) => step.id)
  const notices = [
    ...(omitted.length ? [postNotice] : []),
    ...(missing ? ['The background picture was not given, so the look color is behind the portrait.'] : []),
  ]
  return {
    svg: buildSvg({
      cells,
      style,
      params,
      width,
      height,
      tones: measureShades((height * cells.columns) / (width * cells.rows), face),
      face,
      fontData: base64(new Uint8Array(await response.arrayBuffer())),
      ...(backdrop !== 'transparent' && { background: look.color.background }),
      ...(behind && { photo: behind }),
      ...(fill && { fill }),
      ...(picture && { picture }),
      opacity: styleOpacity,
      // A transparent image has nothing to mix with.
      ...(backdrop !== 'transparent' && { blend }),
      ...(backdrop === 'transparent' && { mask: await dataUrl(subjectMask(photo, crop, native.width, native.height)) }),
    }),
    omitted,
    ...(notices.length && { notice: notices.join(' ') }),
  }
}
