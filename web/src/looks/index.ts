import { hash, luma, rgb, type PostStep, type Recipe } from '../engine'
import { parseRecipe, registry } from '../effects'

export interface Look {
  id: string
  name: string
  recipe: Recipe
}

type Changes = Record<string, unknown>

const look = (id: string, name: string, style: string, params: Changes, rest: Changes = {}): Look => ({
  id,
  name,
  recipe: parseRecipe({ version: 1, style: { id: style, params }, ...rest }),
})

const inks = (background: string, ink: string, accent?: string) => ({ color: { background, ink, accent } })
const photo = (background: string) => ({ color: { mode: 'photo', background } })
const swatches = (background: string, count: number) => ({ color: { mode: 'photo-palette', background, count } })
const post = (id: string, params: Changes = {}, scope = 'all') => ({ id, params, scope })

const noir = inks('#0D0D0F', '#F5F5F2')
const paper = inks('#F3EEE2', '#1E1B18')
const cream = '#F6F1E7'
const night = '#101014'

export const looks: readonly Look[] = [
  look('a-classic', 'ascii classic', 'ascii', { columns: 120 }, noir),
  look('a-newsprint', 'ascii newsprint', 'ascii', { columns: 120, set: 'detailed' }, paper),
  look('a-phosphor', 'ascii phosphor', 'ascii', { columns: 110 }, { ...inks('#031008', '#C8FFD4', '#2FBF5E'), post: [post('bloom', { strength: 0.45, threshold: 0.3 }), post('crt', { intensity: 0.4 })] }),
  look('a-colorcream', 'ascii color on cream', 'ascii', { columns: 120 }, { ...photo(cream), font: 'jetbrains' }),
  look('a-colorblocks', 'ascii color shades', 'ascii', { columns: 150, set: 'blocks' }, photo(night)),
  look('a-overblur', 'ascii over blur', 'ascii', { columns: 110 }, { ...inks('#0D0D0F', '#FFFFFF'), backdrop: 'blurred' }),
  look('a-digits', 'ascii amber digits', 'ascii', { columns: 100, set: 'digits' }, { ...inks('#140C02', '#FFE3A1', '#E8901A'), font: 'departure' }),
  look('a-colordense', 'ascii color dense', 'ascii', { columns: 100, custom: ' oxOX08@#' }, { ...photo('#08080A'), adjust: { brightness: 0.12, saturation: 1.2 }, post: [post('bloom', { strength: 0.6, threshold: 0.15, radius: 0.012 })] }),
  look('e-blue', 'edge ascii blueprint', 'edge-ascii', { columns: 110, edges: 0.55 }, { ...inks('#103A75', '#EEF6FF', '#8FB8F0'), font: 'plex' }),
  look('e-ink', 'edge ascii ink', 'edge-ascii', { columns: 100, edges: 0.6 }, { ...paper, post: [post('outline', { color: '#1E1B18', width: 0.006, gap: 0 })] }),
  look('br-cyan', 'braille cyan', 'braille', { columns: 100, dot: 0.42 }, inks('#051826', '#E6FBFF', '#2EC4D6')),
  look('br-ink', 'braille on white', 'braille', { columns: 110, dot: 0.44 }, inks('#FFFFFF', '#111111')),
  look('h-color', 'half block color', 'half-block', { columns: 120 }, photo(night)),
  look('wf-paper', 'word fill ink', 'word-fill', { columns: 80, weight: 1 }, { ...inks('#F6F1E7', '#111018'), adjust: { contrast: 0.2 } }),
  look('wf-color', 'word fill color', 'word-fill', { columns: 80, weight: 1 }, { ...photo('#FFFFFF'), adjust: { saturation: 1.25 } }),
  look('fc-green', 'falling code', 'falling-code', { columns: 100, trail: 0.7, glow: 0.7 }, { ...inks('#020A05', '#DFFFE6', '#22C55E'), adjust: { brightness: 0.1 }, post: [post('bloom', { strength: 0.5, threshold: 0.25 })] }),
  look('tw-cream', 'typewriter', 'typewriter', { columns: 96 }, { ...inks('#EFE6D2', '#201C1A'), font: 'plex', post: [post('paper-texture', { amount: 0.45 })] }),
  look('tw-color', 'typewriter two ribbon', 'typewriter', { columns: 90 }, { ...inks('#F4EBDD', '#1F1A17', '#B4232A'), font: 'jetbrains', post: [post('paper-texture', { amount: 0.45 })] }),
  look('px-pop', 'pixel punctuation', 'pixel', { columns: 90 }, inks('#1B1233', '#FFE66B', '#FF5C8A')),
  look('d-handheld', 'handheld green', 'dither', { columns: 130, tones: 4 }, inks('#0F380F', '#E0F8CF', '#86C06C')),
  look('d-atkinson', '1-bit desktop', 'dither', { columns: 220, tones: 2, algorithm: 'atkinson' }, inks('#FFFFFF', '#111111')),
  look('d-color', 'dither color', 'dither', { columns: 170, tones: 3, algorithm: 'blue-noise' }, swatches(night, 12)),
  look('led-amber', 'led amber', 'led', { columns: 90 }, inks('#0C0804', '#FFE3A1', '#F2960C')),
  look('led-color', 'led color', 'led', { columns: 100, dot: 0.42 }, photo('#050507')),
  look('ht-sun', 'halftone sunshine', 'halftone', { columns: 90, dot: 0.62 }, inks('#FFD84D', '#1B1233')),
  look('ht-color', 'halftone color', 'halftone', { columns: 110, dot: 0.68 }, photo('#FFFFFF')),
  look('cmyk', 'cmyk offset print', 'cmyk-halftone', { columns: 100 }, { post: [post('paper-texture', { amount: 0.35 })], ...inks('#F4F0E6', '#111111') }),
  look('riso', 'risograph', 'risograph', { columns: 140, offset: 0.4 }, { ...inks('#F4EFE2', '#111111'), color: { mode: 'photo', background: '#F4EFE2' } }),
  look('poster-screen', 'screenprint', 'poster-ink', { columns: 220, tones: 4 }, inks('#F2E8D5', '#14213D', '#D1495B')),
  look('poster-photo', 'poster color', 'poster-ink', { columns: 220, tones: 6 }, swatches(cream, 8)),
  look('stipple-ink', 'stipple ink', 'stipple', { columns: 170 }, inks('#F5F1E8', '#14100E')),
  look('stipple-gold', 'stipple gold', 'stipple', { columns: 150, dot: 0.62 }, inks('#0E1530', '#FFE7A8', '#C9962C')),
  look('wood', 'woodcut', 'woodcut', { columns: 90 }, inks('#EDE3CC', '#17110D')),
  look('comic', 'comic', 'comic', { columns: 130, contour: 0.4 }, photo(cream)),
  look('comic-sticker', 'comic sticker', 'comic', { columns: 130 }, { ...photo('#FF6B6B'), post: [post('drop-shadow', { distance: 0.03, opacity: 0.4 }), post('outline', { width: 0.014, gap: 0, color: '#FFFFFF' })] }),
  look('cut-blue', 'paper cut blue', 'paper-cut', { columns: 100, layers: 6 }, inks('#0B2545', '#EEF4ED', '#5C8DB8')),
  look('cut-color', 'paper cut color', 'paper-cut', { columns: 100 }, { ...photo('#E9C46A') }),
  look('engraved-note', 'banknote', 'engraved', { columns: 120 }, { ...inks('#E8EBD8', '#173F2E'), post: [post('paper-texture', { amount: 0.4 })] }),
  look('scan-navy', 'scanline navy', 'scanlines', { columns: 110 }, inks('#102678', '#F7FAFF', '#95AAE6')),
  look('wave-ink', 'wave lines', 'wave-lines', { columns: 80, height: 0.5, weight: 1.35 }, paper),
  look('spiral-ink', 'spiral', 'spiral', { columns: 90, weight: 1.15 }, paper),
  look('flow-red', 'flow lines', 'flow-lines', { columns: 100, weight: 1.15 }, inks('#F6E9D8', '#7A1F1F')),
  look('contour-topo', 'topographic', 'contour-map', { columns: 90, levels: 9 }, inks('#0F2A22', '#EAF4E2', '#7FBF9A')),
  look('rings', 'concentric rings', 'concentric-rings', { columns: 100 }, photo(night)),
  look('low-photo', 'low poly', 'low-poly', { columns: 52 }, photo(night)),
  look('low-original', 'low poly in place', 'low-poly', { columns: 48 }, { ...photo(night), backdrop: 'original' }),
  look('glass', 'stained glass', 'stained-glass', { columns: 60 }, { ...photo(night), adjust: { saturation: 1.3 }, post: [post('bloom', { strength: 0.25 })] }),
  look('tri-photo', 'triangles', 'triangles', { columns: 34, detail: 0.7 }, photo('#1D1D22')),
  look('pack-photo', 'bubbles', 'circle-packing', { columns: 70 }, photo(night)),
  look('pack-light', 'confetti', 'circle-packing', { columns: 70 }, { ...inks('#FFF8EF', '#1D2D50', '#F25F5C') }),
  look('hex-photo', 'honeycomb', 'hex-mosaic', { columns: 80, gap: 0.08 }, photo(night)),
  look('voxel-photo', 'voxel cubes', 'voxel', { columns: 80 }, photo(night)),
  look('bricks', 'toy bricks', 'toy-bricks', { columns: 68 }, { ...photo('#1F6FB2'), adjust: { saturation: 1.15 } }),
  look('stitch', 'cross-stitch', 'cross-stitch', { columns: 90 }, photo('#E4DBC4')),
  look('knit', 'knit sweater', 'knit', { columns: 80 }, inks('#9E1B22', '#F6EEDF')),
  look('beads', 'fuse beads', 'fuse-beads', { columns: 76 }, { ...photo('#FFFFFF'), adjust: { saturation: 1.2 } }),
  look('tiles', 'tile mosaic', 'mosaic', { columns: 72 }, photo('#2A2522')),
  look('oil', 'oil portrait', 'oil-paint', { columns: 70 }, { ...photo('#2B2622'), post: [post('paper-texture', { amount: 0.3 })] }),
  look('oil-blur', 'painted over blur', 'oil-paint', { columns: 70 }, { ...photo(night), backdrop: 'blurred' }),
  look('pencil', 'pencil sketch', 'pencil-sketch', { columns: 160 }, inks('#F5F1E8', '#2A2A33')),
  look('pencil-color', 'colored pencil', 'pencil-sketch', { columns: 160, shading: 0.8 }, photo(cream)),
  look('hatch', 'sepia crosshatch', 'crosshatch', { columns: 90, wash: 0.5 }, inks('#F1E4CB', '#3B2314')),
  look('block-duo', 'duotone blocks', 'full-block', { columns: 130 }, inks('#23155B', '#FFE3D3', '#FF6F91')),
  look('x-vhs', 'video tape', 'half-block', { columns: 200 }, { ...photo(night), backdrop: 'original', post: [post('vhs'), post('chromatic-aberration', { amount: 0.004 })] }),
  look('x-popduo', 'duotone backdrop', 'comic', { columns: 130 }, { ...photo(night), backdrop: 'original', post: [post('duotone', { shadows: '#1B1464', lights: '#FF8E72' }, 'background')] }),
  look('x-zoom', 'painted rush', 'oil-paint', { columns: 70 }, { ...photo(night), backdrop: 'original', post: [post('zoom-blur', {}, 'background')] }),
]

/** Background, ink and accent of the palettes Shuffle draws from, dark grounds and light ones apart. */
const palettes = {
  dark: [
    ['#0D0D0F', '#F5F5F2'],
    ['#2C0842', '#F7FAFF', '#BBA4D3'],
    ['#0B1020', '#F4F1E8', '#7C8CFF'],
    ['#0F2A22', '#EAF4E2', '#7FBF9A'],
    ['#1A0E0A', '#FFE9D2', '#E0703C'],
    ['#102678', '#F7FAFF', '#95AAE6'],
  ],
  light: [
    ['#F3EEE2', '#1E1B18'],
    ['#F6E9D8', '#5A1616', '#C8553D'],
    ['#E4EFFF', '#102678', '#2563EF'],
    ['#E7F3EA', '#0E3B31', '#3F8B72'],
    ['#FBE8E4', '#3D0E36', '#C4466A'],
    ['#FFFFFF', '#2C0842', '#9E75BD'],
  ],
} as const

/** A post effect Shuffle may add or change, and the range of its one setting. */
type Change = readonly [id: string, param: string, low: number, high: number]

const changes: Record<keyof typeof palettes, readonly Change[]> = {
  dark: [
    ['vignette', 'amount', 0.25, 0.5],
    ['grain', 'amount', 0.1, 0.22],
    ['bloom', 'strength', 0.2, 0.45],
    ['chromatic-aberration', 'amount', 0.0015, 0.003],
  ],
  light: [
    ['paper-texture', 'amount', 0.25, 0.5],
    ['grain', 'amount', 0.1, 0.22],
    ['chromatic-aberration', 'amount', 0.0015, 0.003],
  ],
}

/**
 * A variation of a look: another palette, a little more or less detail and one post effect added
 * or changed. In the photo color modes only the background changes, so that skin keeps its color,
 * and a dark ground stays dark. The same look and seed give the same recipe.
 */
export function shuffle({ recipe }: Look, seed: number): Recipe {
  const random = (salt: number) => hash(seed, salt, 0)
  const pick = <T>(list: readonly T[], salt: number): T => list[Math.floor(random(salt) * list.length)]!
  const { style, color } = recipe

  const ground = luma(rgb(color.mode === 'palette' ? color.ink : '#FFFFFF')) > luma(rgb(color.background)) ? 'dark' : 'light'
  const [background, ink, accent] = pick(
    palettes[ground].filter(([each]) => each !== color.background),
    1,
  )

  const columns = registry.styles.find(({ id }) => id === style.id)!.params.find(({ id }) => id === 'columns')!
  const { min, max } = columns as { min: number; max: number }
  const dense = Math.round((style.params.columns as number) * (0.9 + 0.25 * random(2)))

  const [id, param, low, high] = pick(changes[ground], 3)
  const found = recipe.post.find((step) => step.id === id)
  const value = low + (high - low) * random(4)
  const step: PostStep = { id, scope: found?.scope ?? 'all', params: { ...found?.params, [param]: value } }

  return parseRecipe({
    ...recipe,
    style: { id: style.id, params: { ...style.params, columns: Math.max(min, Math.min(max, dense)) } },
    color: color.mode === 'palette' ? { ...color, background, ink, accent } : { ...color, background },
    post: [...recipe.post.filter((each) => each.id !== id), step],
  })
}
