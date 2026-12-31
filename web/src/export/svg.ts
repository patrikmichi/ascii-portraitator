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
  cutout,
  hasAlpha,
  maskAlpha,
  gradientLine,
  createCellGrid,
  groundOf,
  layersOf,
  shows,
  missingPicture,
  pictureSize,
  type LayerStatus,
  type Scope,
  softened,
  type Gradient,
  layoutText,
  isMerged,
  nodeById,
  sideRecipe,
  type AnyRecipe,
  type MergedRecipe,
  letterInto,
  loadLettering,
} from '../engine'
import { isTextStyle, layerName, type TextStyle } from './text'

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

/** What one layer's marks are drawn from. */
export interface SvgMarks {
  cells: CellGrid
  style: TextStyle
  /** `gap` of the block styles, `dot` of braille and the looks of the character styles. */
  params: Recipe['style']['params']
  /** How much of its cell each shade character covers, which are drawn as even tones. */
  tones: Readonly<Record<'░' | '▒' | '▓', number>>
  /** The font the characters are in, the first one by default. */
  face?: Font
  /** That font's file, as base64. */
  fontData: string
  /** How much of the marks covers what is behind them, 1 by default. */
  opacity?: number
  /** How the marks mix with what is behind them. */
  blend?: Blend
  /** `subject` by default. */
  area?: Scope
}

/** The bottom layer, the backdrop and what lies on them. */
export interface SvgInput extends SvgMarks {
  /** Laid over everything, from the bottom up. */
  texts?: readonly SvgText[]
  /** A color or gradient over the background color. */
  fill?: { paint: string | Gradient; opacity: number }
  picture?: { href: string; size: { width: number; height: number }; opacity: number }
  width: number
  height: number
  /** Color behind everything, left out for a transparent image. */
  background?: string
  /**
   * Photo behind the marks as a data URL, how far to blur it in pixels, how far it reaches
   * beyond each side of the image, as a share of the image's side, and how much of the
   * background it covers.
   */
  photo?: { href: string; blur: number; bleed: readonly [number, number]; opacity?: number }
  /** Grayscale data URL over the whole image; the marks show where it is white. */
  mask?: string
  /** The photo's own alpha, which ends everything where it lies apart from the mask. */
  ends?: string
  /**
   * The mask's negative. With it the layers meet along the mask: those of the background show
   * where the mask is black, those of the subject where it is white, those of all in both.
   */
  outside?: string
  /** The bottom layer is left out. */
  hidden?: boolean
  /** The layers above the bottom one. */
  upper?: readonly SvgMarks[]
  /** The picture is one of several in a document, whose styles would reach the others. */
  nested?: boolean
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

/** The family and file of each font, and how its text is set. */
function fontRules(layers: readonly SvgMarks[], shared: boolean): string {
  const faces = new Map(layers.map(({ face = font, fontData }) => [face.family, { face, fontData }]))
  const rules = [...faces.values()].map(({ face, fontData }) => {
    const [type, format] = face.file.endsWith('.otf') ? ['otf', 'opentype'] : ['ttf', 'truetype']
    return `@font-face{font-family:'${face.family}';font-weight:700;src:url(data:font/${type};base64,${fontData}) format('${format}')}`
  })
  // With one font for all, the rule names it. Otherwise each layer's group does.
  const family = shared ? `font-family:'${[...faces.keys()][0]}';` : ''
  return `${rules.join('')}text{${family}font-weight:700;white-space:pre;text-rendering:geometricPrecision}`
}

/** One layer's marks: what they need defined, and a group of them that takes further attributes. */
function marksOf(input: SvgMarks, width: number, height: number, suffix: string, shared: boolean) {
  const { cells, style, params, tones, face = font, opacity = 1, blend = 'normal' } = input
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
        marks.push(text(0, ` fill-opacity="${round(strength)}" filter="url(#glow${suffix})"`))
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

  // Tall characters end at their row, as they do in the renderer's atlas.
  const content = lines.map((marks, row) =>
    characters && marks.length ? `<g clip-path="url(#row${suffix}${row})">\n${marks.join('\n')}\n</g>` : marks.join('\n'),
  )
  const clips = lines.map((marks, row) =>
    characters && marks.length
      ? `<clipPath id="row${suffix}${row}"><path d="M0 ${round(row * cellHeight)}H${width}V${round((row + 1) * cellHeight)}H0z"/></clipPath>`
      : '',
  )
  const size = characters ? cellWidth / face.advance : em
  // A group is drawn as one layer before it is faded or mixed, as the renderer's is.
  const fade = `${opacity < 1 ? ` opacity="${round(opacity)}"` : ''}${blend !== 'normal' ? ` style="mix-blend-mode:${blend}"` : ''}`
  const family = shared ? '' : ` font-family="${face.family}"`
  return {
    area: input.area ?? 'subject',
    filter: glow
      ? `<filter id="glow${suffix}" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${round(cellWidth * 0.11)}"/></filter>`
      : '',
    clips: clips.join(''),
    group: (attributes = '') =>
      `<g font-size="${round(size)}"${characters ? ' text-anchor="middle"' : ''}${family}${attributes}${fade}>\n${[...blocks, ...content].filter(Boolean).join('\n')}\n</g>`,
  }
}

/** A text laid over the picture, as the outlines of its letters about its centre. */
export interface SvgText {
  content: string
  x: number
  y: number
  rotation: number
  path: string
  color: string
  /** `width` in pixels, outwards from the letters. */
  outline?: { width: number; color: string }
  opacity: number
  blend: Blend
}

const attribute = (text: string) => escape(text).replace(/"/g, '&quot;').replace(/\n/g, '&#10;')

/** The outline lies under the letters, so that it takes nothing from them. */
function textGroup({ content, x, y, rotation, path, color, outline, opacity, blend }: SvgText): string {
  const fade = `${opacity < 1 ? ` opacity="${round(opacity)}"` : ''}${blend !== 'normal' ? ` style="mix-blend-mode:${blend}"` : ''}`
  const edged = outline
    ? ` stroke="${outline.color}" stroke-width="${round(2 * outline.width)}" stroke-linejoin="round" paint-order="stroke"`
    : ''
  const placed = `translate(${round(x)} ${round(y)})${rotation ? ` rotate(${round(rotation)})` : ''}`
  return `<g transform="${placed}" role="img" aria-label="${attribute(content)}"${fade}><path d="${path}" fill="${color}"${edged}/></g>`
}

/** The layers as SVG, each mark a text element in the embedded font, and the texts over them. */
export function buildSvg(input: SvgInput): string {
  const { width, height, background, photo, mask, outside, fill, upper = [] } = input
  const covers = photo?.opacity !== undefined && photo.opacity < 1 ? ` opacity="${round(photo.opacity)}"` : ''
  const stack = [...(input.hidden ? [] : [input]), ...upper]
  const shared = !input.nested && new Set(stack.map(({ face = font }) => face.family)).size <= 1
  const layers = stack.map((each) => marksOf(each, width, height, each === input ? '' : `-${upper.indexOf(each) + 1}-`, shared))

  const image = (href: string, [left, top]: readonly [number, number] = [0, 0], extra = '') =>
    `<image href="${href}" x="${round(-left * width)}" y="${round(-top * height)}" width="${round(width * (1 + 2 * left))}" height="${round(height * (1 + 2 * top))}" preserveAspectRatio="none"${extra}/>`
  const masking = (id: string, href: string) =>
    `<mask id="${id}" maskUnits="userSpaceOnUse" x="0" y="0" width="${width}" height="${height}">${image(href)}</mask>`
  const ground = [
    background ? `<rect width="${width}" height="${height}" fill="${background}"/>` : '',
    fill ? filled(fill, width, height) : '',
    input.picture ? placed(input.picture, width, height) : '',
    photo ? image(photo.href, photo.bleed, `${photo.blur ? ' filter="url(#blur)"' : ''}${covers}`) : '',
  ]

  const subject = ' mask="url(#subject)"'
  let body: string[]
  if (outside) {
    // A layer of the whole photo is in both stacks, and its marks are written once.
    const written = new Set<(typeof layers)[number]>()
    const drawn = (area: Scope) =>
      layers.flatMap((each, i) => {
        if (each.area !== 'all' && each.area !== area) return []
        if (each.area !== 'all') return [each.group()]
        if (written.has(each)) return [`<use xlink:href="#layer-${i}"/>`]
        written.add(each)
        return [each.group(` id="layer-${i}"`)]
      })
    if (background) {
      // Over an opaque backdrop the outside stack lies whole, and the inside one over it through
      // the mask: the same mix, in the plain terms that every SVG program knows.
      body = [`<g id="ground">`, ...ground, '</g>', ...drawn('background'), `<g${subject}>`, '<use xlink:href="#ground"/>', ...drawn('subject'), '</g>']
    } else {
      // Without one, the two sides of the edge have to add up, which only `plus-lighter` does.
      body = [
        '<g style="isolation:isolate">',
        '<g mask="url(#rest)">',
        ...drawn('background'),
        '</g>',
        `<g${subject} style="mix-blend-mode:plus-lighter">`,
        ...drawn('subject'),
        '</g>',
        '</g>',
      ]
    }
  } else {
    const uncut = layers.some(({ area }) => area !== 'subject')
    if (!mask) body = [...ground, ...layers.map((each) => each.group())]
    else if (uncut) body = [...ground, ...layers.map((each) => each.group(each.area === 'subject' ? subject : ''))]
    else if (layers.length === 1) body = [...ground, layers[0]!.group(subject)]
    else body = [...ground, `<g${subject}>`, ...layers.map((each) => each.group()), '</g>']
  }

  if (input.ends) body = ['<g mask="url(#ends)">', ...body, '</g>']

  const linked = body.some((part) => part.includes('xlink:href')) ? ' xmlns:xlink="http://www.w3.org/1999/xlink"' : ''
  return `<svg xmlns="http://www.w3.org/2000/svg"${linked} width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
<desc>${postNotice}</desc>
<style>${fontRules(stack.length ? stack : [input], shared)}</style>
${layers.map((each) => each.filter).join('')}
${photo?.blur ? `<filter id="blur" color-interpolation-filters="sRGB"><feGaussianBlur stdDeviation="${round(photo.blur)}"/></filter>` : ''}
${layers.map((each) => each.clips).join('')}
${mask ? masking('subject', mask) : ''}
${input.ends ? masking('ends', input.ends) : ''}
${outside ? masking('rest', outside) : ''}
${[...body, ...(input.texts ?? []).map(textGroup)].filter(Boolean).join('\n')}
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
function subjectMask(photo: Photo, crop: NonNullable<Photo['crop']>, width: number, height: number): Bitmap {
  const scaled = resample(cutout(photo), width, height, crop)
  for (let i = 0; i < scaled.data.length; i += 4) {
    scaled.data.fill(scaled.data[i + 3]!, i, i + 3)
    scaled.data[i + 3] = 255
  }
  return scaled
}

function negative({ width, height, data }: Bitmap): Bitmap {
  return { width, height, data: data.map((value, i) => (i % 4 === 3 ? value : 255 - value)) }
}

export interface Svg {
  svg: string
  /** Post effects of the recipe that the SVG does not have. */
  omitted: string[]
  /** What to tell the person exporting, when something was left out. */
  notice?: string
}

type SvgOptions = {
  size: number
  /** With a `phase`, of a moving picture as it stands there. */
  phase?: number | undefined
}

/** Ids of one side's document, which stand apart from those of the others beside it. */
const renamed = (svg: string, prefix: string) => svg.replace(/(\sid="|url\(#|href="#)/g, `$1${prefix}`)

/**
 * The sides of a merged picture in one document, each laid over the one below by the merge's blend,
 * opacity and mask. A side without an SVG form is left out, and the effects of the merges are.
 */
async function mergedSvg(renderer: Renderer, photo: Photo, picture: MergedRecipe, options: SvgOptions): Promise<Svg> {
  const omitted: string[] = []
  const left = new Set<string>()
  const notices = new Set<string>()
  const definitions: string[] = []
  let size: { width: number; height: number } | undefined
  const looks = picture.nodes.filter((each) => each.type === 'look')
  /** A side that several merges take in is in the document as often, under ids of its own each time. */
  let written = 0

  const node = async (id: string): Promise<string | undefined> => {
    const each = nodeById(picture, id)
    if (each.type === 'look') {
      const look = sideRecipe(picture, each)
      const textless = layersOf(look, turnedPhoto(photo)).filter(shows).some(({ layer }) => !isTextStyle(layer.style.id, layer.style.params))
      if (textless) {
        left.add(`Side ${looks.indexOf(each) + 1} (${look.style.id}) has no SVG form and is left out.`)
        return
      }
      const drawn = await lookSvg(renderer, photo, look, options, true)
      omitted.push(...drawn.omitted)
      if (drawn.notice) notices.add(drawn.notice)
      size ??= drawn.size
      // The document of the whole says once what its effects leave out.
      return renamed(drawn.svg.replace(`<desc>${postNotice}</desc>\n`, ''), `s${++written}-`).trim()
    }
    const [first, second] = [await node(each.inputs[0]), await node(each.inputs[1])]
    omitted.push(...each.post.map((step) => step.id))
    if (each.post.length) notices.add(postNotice)
    // A second input without an SVG form leaves the first as it is. Without the first, the second
    // is still masked and faded.
    if (second === undefined) return first
    const { width, height } = size!
    let masking = ''
    if (each.mask) {
      const name = `merge-${definitions.length}`
      const matte = await renderer.matte(photo, picture, each.mask)
      const gray = new Uint8ClampedArray(matte.data.length * 4).fill(255)
      matte.data.forEach((value, i) => gray.fill(value, i * 4, i * 4 + 3))
      const href = await dataUrl({ width: matte.width, height: matte.height, data: gray })
      definitions.push(
        `<mask id="${name}" maskUnits="userSpaceOnUse" x="0" y="0" width="${width}" height="${height}"><image href="${href}" width="${width}" height="${height}" preserveAspectRatio="none"/></mask>`,
      )
      masking = ` mask="url(#${name})"`
    }
    const fade = each.opacity < 1 ? ` opacity="${round(each.opacity)}"` : ''
    const mix = each.blend !== 'normal' ? ` style="mix-blend-mode:${each.blend}"` : ''
    const under = first === undefined ? '' : `${first}\n`
    return `<g style="isolation:isolate">\n${under}<g${masking}${fade}${mix}>\n${second}\n</g>\n</g>`
  }

  const body = await node(picture.nodes.at(-1)!.id)
  if (body === undefined) throw new Error('No side of this merged picture has an SVG form.')
  const { width, height } = size!
  const said = [...notices, ...left]
  return {
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
${omitted.length ? `<desc>${postNotice}</desc>\n` : ''}${definitions.join('\n')}
${body}
</svg>
`,
    omitted,
    ...(said.length && { notice: said.join(' ') }),
  }
}

export async function toSvg(renderer: Renderer, photo: Photo, recipe: AnyRecipe, options: SvgOptions): Promise<Svg> {
  if (isMerged(recipe)) return mergedSvg(renderer, photo, recipe, options)
  const { size: _, ...svg } = await lookSvg(renderer, photo, recipe, options)
  return svg
}

async function lookSvg(
  renderer: Renderer,
  given: Photo,
  recipe: Recipe,
  { size, phase }: SvgOptions,
  nested = false,
): Promise<Svg & { size: { width: number; height: number } }> {
  const photo = turnedPhoto(given)
  const look = renderer.parse(recipe)
  const states = layersOf(look, photo)
  const drawn = states.filter(shows)
  const textless = drawn.find(({ layer }) => !isTextStyle(layer.style.id, layer.style.params))
  if (textless) {
    const what = states.length === 1 ? `This ${look.style.id} look` : `Layer ${layerName(textless)}`
    throw new Error(`${what} has no SVG form.`)
  }
  const crop = photo.crop ?? { x: 0, y: 0, width: photo.image.width, height: photo.image.height }
  const { width, height } = fitSize(crop, size)

  /** What draws one layer, with the font file it needs. */
  const files = new Map<string, Promise<string>>()
  const file = (face: Font) => {
    let found = files.get(face.file)
    if (!found) {
      found = fetch(import.meta.env.BASE_URL + face.file).then(async (response) => {
        if (!response.ok) throw new Error(`The font could not be loaded: ${response.status}`)
        return base64(new Uint8Array(await response.arrayBuffer()))
      })
      files.set(face.file, found)
    }
    return found
  }
  const marks = async ({ index, layer }: LayerStatus, given?: CellGrid): Promise<SvgMarks> => {
    const { id, params } = layer.style
    const style = id as TextStyle
    const cells = given ?? (await renderer.cells(photo, look, index, { cut: true, phase }))
    const face = shaped.includes(style) ? font : fontById(layer.font)
    return {
      cells,
      style,
      params,
      tones: measureShades((height * cells.columns) / (width * cells.rows), face),
      face,
      fontData: await file(face),
      opacity: layer.opacity,
      blend: layer.blend,
      area: layer.area,
    }
  }
  // Without a cutout every layer covers everything, so none is masked by area.
  const areas = (each: SvgMarks): SvgMarks => (photo.mask ? each : { ...each, area: 'subject' })
  const layers: SvgMarks[] = []
  for (const each of drawn) layers.push(areas(await marks(each)))
  const hidden = drawn[0]?.index !== 0
  const upper = hidden ? layers : layers.slice(1)
  // What `buildSvg` wants of a bottom layer that is not drawn needs no marks of its own.
  const bottom = hidden
    ? { ...(layers[0] ?? (await marks(states[0]!, createCellGrid(1, 1)))), blend: 'normal' as const }
    : layers[0]!

  const { backdrop, backdropSoftness, backdropOpacity } = look
  // As in the renderer: two stacks mixed by the mask, where one group cannot be masked at once.
  const apart =
    photo.mask !== undefined &&
    (drawn.some(({ layer }) => layer.area === 'background') ||
      (backdrop === 'transparent' &&
        drawn.some(({ layer }) => layer.area === 'all') &&
        drawn.filter(({ layer }) => layer.area === 'subject').length > 1))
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
    ...(states.some((each) => each.omitted === 'no cutout') ? ['Without a cutout, background layers are left out.'] : []),
  ]
  const transparent = backdrop === 'transparent'
  const lettering = await loadLettering(look.texts)
  // As in the renderer: a layer of the whole photo ends where the photo's own alpha does.
  const ends = transparent && photo.mask !== undefined && drawn.some(({ layer }) => layer.area === 'all') && hasAlpha(photo.image)
  const masked = ends ? { image: maskAlpha(photo) } : photo
  const subject = transparent || apart ? subjectMask(masked, crop, native.width, native.height) : undefined
  const photoAlpha = ends ? subjectMask({ image: photo.image }, crop, native.width, native.height) : undefined
  // Letters in the photo count as subject, as they do in the picture.
  const into = lettering.filter(({ text }) => text.into)
  if (into.length) {
    const blank = { width: native.width, height: native.height, data: new Uint8ClampedArray(native.width * native.height * 4) }
    const { coverage } = letterInto(blank, into)
    for (const mask of [subject, photoAlpha]) {
      if (!mask) continue
      coverage.forEach((covered, i) => {
        const under = mask.data[i * 4]!
        if (covered) mask.data.fill(under + Math.round((covered * (255 - under)) / 255), i * 4, i * 4 + 3)
      })
    }
  }
  // Those under the effects first, as the picture stacks them.
  const over = lettering.filter(({ text }) => !text.into)
  const texts = [...over.filter(({ text }) => text.effects), ...over.filter(({ text }) => !text.effects)].map(
    ({ text, font }): SvgText => {
      const { box, path, outline } = layoutText(text, { width, height }, font)
      return {
        content: text.content,
        x: box.x,
        y: box.y,
        rotation: text.rotation,
        path,
        color: text.color,
        ...(text.outline && { outline: { width: outline, color: text.outline.color } }),
        opacity: text.opacity,
        blend: text.blend,
      }
    },
  )
  return {
    svg: buildSvg({
      ...bottom,
      // A transparent image has nothing to mix the bottom layer with.
      ...(transparent && { blend: 'normal' as const }),
      ...(hidden && { hidden }),
      upper,
      width,
      height,
      ...(texts.length && { texts }),
      ...(!transparent && { background: groundOf(look) }),
      ...(behind && { photo: behind }),
      ...(fill && { fill }),
      ...(picture && { picture }),
      ...(subject && { mask: await dataUrl(subject) }),
      ...(photoAlpha && { ends: await dataUrl(photoAlpha) }),
      ...(apart && { outside: await dataUrl(negative(subject!)) }),
      ...(nested && { nested }),
    }),
    size: { width, height },
    omitted,
    ...(notices.length && { notice: notices.join(' ') }),
  }
}
