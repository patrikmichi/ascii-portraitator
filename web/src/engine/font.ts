export interface Font {
  id: string
  label: string
  family: string
  file: string
  /** Width of every character, in ems. */
  advance: number
  /** Distance of the baseline from the top of a cell, in cell heights. */
  baseline: number
  /** Where the outlines of the full block and, in the first font, the disc lie, in ems above the baseline. */
  block: Outline
}

export interface Outline {
  left: number
  right: number
  top: number
  bottom: number
}

/** The bundled monospace fonts, the default first. Their licenses are beside them in `public/fonts`. */
export const fonts = [
  {
    id: 'dejavu',
    label: 'DejaVu Sans Mono',
    family: 'Portraitator Mono',
    file: 'fonts/DejaVuSansMono-Bold.ttf',
    advance: 0.602,
    baseline: 0.79,
    block: { left: -20 / 2048, right: 1253 / 2048, top: 1921 / 2048, bottom: -512 / 2048 },
  },
  {
    id: 'jetbrains',
    label: 'JetBrains Mono',
    family: 'Portraitator JetBrains',
    file: 'fonts/JetBrainsMono-Bold.ttf',
    advance: 0.6,
    baseline: 0.79,
    block: { left: 0, right: 0.6, top: 1.02, bottom: -0.3 },
  },
  {
    id: 'plex',
    label: 'IBM Plex Mono',
    family: 'Portraitator Plex',
    file: 'fonts/IBMPlexMono-Bold.ttf',
    advance: 0.6,
    baseline: 0.79,
    block: { left: 0, right: 0.6, top: 0.95, bottom: -0.35 },
  },
  {
    id: 'departure',
    label: 'Departure Mono (pixel)',
    family: 'Portraitator Departure',
    file: 'fonts/DepartureMono-Regular.otf',
    advance: 7 / 11,
    baseline: 0.78,
    block: { left: 0, right: 7 / 11, top: 1, bottom: -3 / 11 },
  },
] as const satisfies readonly Font[]

export type FontId = (typeof fonts)[number]['id']

/** The font a recipe gets when it names none, also used for lettering. */
export const font: Font = fonts[0]

export const fontById = (id: FontId): Font => fonts.find((each) => each.id === id)!

/** The code points a TrueType font has a glyph for, read from its `cmap` table. */
export function fontCoverage(buffer: ArrayBuffer): (codePoint: number) => boolean {
  const view = new DataView(buffer)
  let cmap = 0
  for (let i = 0; i < view.getUint16(4); i++) {
    // 'cmap'
    if (view.getUint32(12 + i * 16) === 0x636d6170) cmap = view.getUint32(20 + i * 16)
  }
  const subtables = Array.from(
    { length: cmap ? view.getUint16(cmap + 2) : 0 },
    (_, i) => cmap + view.getUint32(cmap + 8 + i * 8),
  )
  const full = subtables.find((offset) => view.getUint16(offset) === 12)
  if (full !== undefined) {
    const groups = Array.from({ length: view.getUint32(full + 12) }, (_, i) => full + 16 + i * 12)
    return (code) => groups.some((group) => code >= view.getUint32(group) && code <= view.getUint32(group + 4))
  }
  const basic = subtables.find((offset) => view.getUint16(offset) === 4)
  if (basic === undefined) throw new Error('The font has no Unicode character map.')
  const count = view.getUint16(basic + 6) / 2
  const ends = basic + 14
  const starts = ends + count * 2 + 2
  const deltas = starts + count * 2
  const offsets = deltas + count * 2
  return (code) => {
    for (let i = 0; i < count; i++) {
      if (code > view.getUint16(ends + i * 2)) continue
      const start = view.getUint16(starts + i * 2)
      if (code < start) return false
      const delta = view.getUint16(deltas + i * 2)
      const offset = view.getUint16(offsets + i * 2)
      if (!offset) return ((code + delta) & 0xffff) !== 0
      return view.getUint16(offsets + i * 2 + offset + (code - start) * 2) !== 0
    }
    return false
  }
}

export interface LoadedFont {
  has(codePoint: number): boolean
}

async function load({ family, file }: Font): Promise<LoadedFont> {
  const response = await fetch(import.meta.env.BASE_URL + file)
  if (!response.ok) throw new Error(`The font could not be loaded: ${response.status}`)
  const bytes = await response.arrayBuffer()
  // Every file is registered as bold, so that no browser thickens one that has no bold cut.
  const face = await new FontFace(family, bytes, { weight: '700' }).load()
  // Workers have their own font set and no document.
  const set = 'document' in globalThis ? document.fonts : (globalThis as unknown as { fonts: FontFaceSet }).fonts
  set.add(face)
  return { has: fontCoverage(bytes) }
}

const loading = new Map<string, Promise<LoadedFont>>()

export function loadFont(face: Font = font): Promise<LoadedFont> {
  let loaded = loading.get(face.family)
  if (!loaded) {
    loaded = load(face).catch((error: unknown) => {
      loading.delete(face.family)
      throw error
    })
    loading.set(face.family, loaded)
  }
  return loaded
}

export interface Atlas {
  width: number
  height: number
  /** One coverage image per character, one after another. */
  data: Uint8Array
}

const glyphWidth = 64

/** Draws the characters of a loaded font for cells that are `aspect` times as high as wide. */
export function drawAtlas(glyphs: readonly string[], aspect: number, face: Font = font): Atlas {
  const width = glyphWidth
  const height = Math.max(1, Math.round(glyphWidth * aspect))
  const context = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })
  if (!context) throw new Error('cannot create a canvas for the glyphs')
  context.font = `700 ${width / face.advance}px "${face.family}"`
  context.textAlign = 'center'
  context.textBaseline = 'alphabetic'
  context.fillStyle = '#fff'
  const data = new Uint8Array(width * height * glyphs.length)
  glyphs.forEach((glyph, layer) => {
    context.clearRect(0, 0, width, height)
    context.fillText(glyph, width / 2, height * face.baseline)
    const pixels = context.getImageData(0, 0, width, height).data
    for (let i = 0; i < width * height; i++) data[layer * width * height + i] = pixels[i * 4 + 3]!
  })
  return { width, height, data }
}
