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
/** Skin keeps the color it has in the photo: automatic exposure would lift dark skin far toward light. */
const asTaken = { auto: false }
const truePhoto = (background: string) => ({ ...photo(background), adjust: asTaken })

export const looks: readonly Look[] = [
  look('a-classic', 'A1', 'ascii', { columns: 100 }, { ...noir, adjust: { contrast: 0.2, gamma: 1.2 }, post: [post('bloom', { strength: 0.35, threshold: 0.2, radius: 0.008 })] }),
  look('a-newsprint', 'A2', 'ascii', { columns: 100, set: 'detailed' }, { ...paper, adjust: { gamma: 0.65, contrast: 0.35 } }),
  look('a-phosphor', 'A3', 'ascii', { columns: 100 }, { ...inks('#031008', '#D8FFE2', '#3BD672'), adjust: { gamma: 1.2 }, post: [post('bloom', { strength: 0.45, threshold: 0.3 }), post('crt', { intensity: 0.4 })] }),
  look('a-colorblocks', 'A4', 'ascii', { columns: 150, set: 'blocks' }, truePhoto(night)),
  look('a-colordense', 'A5', 'ascii', { columns: 100, custom: ' oxOX08@#' }, { ...truePhoto('#08080A'), post: [post('bloom', { strength: 0.6, threshold: 0.15, radius: 0.012 })] }),
  look('a-light', 'A6', 'ascii', { columns: 110, custom: ' oxOX08@#' }, truePhoto(cream)),
  look('e-lines', 'E1', 'edge-ascii', { columns: 80, edges: 0.8, fill: false }, { ...inks('#F3EEE2', '#14110F'), font: 'jetbrains' }),
  look('e-neon', 'E2', 'edge-ascii', { columns: 90, edges: 0.8, fill: false }, { ...inks('#0B0620', '#7DF9FF'), post: [post('bloom', { strength: 0.7, threshold: 0.2 }), post('outline', { color: '#FF4FD8', width: 0.006, gap: 0 })] }),
  look('e-fill', 'E3', 'edge-ascii', { columns: 80, edges: 0.7 }, { ...inks('#103A75', '#FFFFFF'), adjust: { contrast: 0.3 } }),
  look('br-cyan', 'braille cyan', 'braille', { columns: 100, dot: 0.45 }, inks('#051826', '#E6FBFF', '#2EC4D6')),
  look('br-ink', 'braille on white', 'braille', { columns: 110, dot: 0.46 }, inks('#FFFFFF', '#111111')),
  look('h-color', 'half block color', 'half-block', { columns: 120 }, truePhoto(night)),
  look('wf-paper', 'W1', 'word-fill', { columns: 90, weight: 1 }, { ...inks('#F6F1E7', '#0B0A12'), adjust: { gamma: 0.55, contrast: 0.35 } }),
  look('wf-dark', 'W2', 'word-fill', { columns: 90, weight: 1 }, { ...inks('#14110F', '#FFF4DE', '#D9A45B'), adjust: { gamma: 1.3, contrast: 0.2 } }),
  look('fc-green', 'F1', 'falling-code', { columns: 120, trail: 0.2, glow: 0.8 }, { ...inks('#020A05', '#F0FFF3', '#2FE06A'), adjust: { contrast: 0.35, gamma: 1.3 }, post: [post('bloom', { strength: 0.6, threshold: 0.3 })] }),
  look('fc-rim', 'F2', 'falling-code', { columns: 130, trail: 0.15 }, { ...inks('#020A05', '#C9FFD6', '#2FE06A'), adjust: { gamma: 1.5 }, post: [post('outline', { color: '#B6FFC9', width: 0.003, gap: 0 }), post('bloom', { strength: 0.5, threshold: 0.3 })] }),
  look('tw-cream', 'T1', 'typewriter', { columns: 84 }, { ...inks('#EFE6D2', '#16120F'), adjust: { gamma: 0.75, contrast: 0.3 }, font: 'plex', post: [post('paper-texture', { amount: 0.3 })] }),
  look('px-pop', 'pixel punctuation', 'pixel', { columns: 100 }, { ...inks('#160E2E', '#FFF3A6', '#FF3D7F'), adjust: { contrast: 0.3 } }),
  look('d-handheld', 'handheld green', 'dither', { columns: 130, tones: 4 }, inks('#0F380F', '#E0F8CF', '#86C06C')),
  look('d-atkinson', '1-bit desktop', 'dither', { columns: 220, tones: 2, algorithm: 'atkinson' }, inks('#FFFFFF', '#111111')),
  look('d-color', 'dither color', 'dither', { columns: 170, tones: 3, algorithm: 'blue-noise' }, { ...swatches(night, 16), adjust: asTaken }),
  look('led-amber', 'led amber', 'led', { columns: 90 }, inks('#0C0804', '#FFE3A1', '#F2960C')),
  look('led-color', 'led color', 'led', { columns: 100, dot: 0.45 }, truePhoto('#050507')),
  look('ht-sun', 'halftone sunshine', 'halftone', { columns: 90, dot: 0.62 }, inks('#FFD84D', '#1B1233')),
  look('ht-color', 'halftone color', 'halftone', { columns: 110, dot: 0.7 }, truePhoto('#FFFFFF')),
  look('cmyk', 'cmyk offset print', 'cmyk-halftone', { columns: 110 }, { ...truePhoto(cream), post: [post('paper-texture', { amount: 0.35 })] }),
  look('riso', 'risograph', 'risograph', { columns: 140, offset: 0.4 }, inks('#F4EFE2', '#1B2A6B', '#FF5C6C')),
  look('poster-screen', 'screenprint', 'poster-ink', { columns: 220, tones: 4 }, inks('#F2E8D5', '#14213D', '#D1495B')),
  look('poster-sticker', 'P2', 'poster-ink', { columns: 260, tones: 7 }, { ...swatches('#2EC4B6', 12), adjust: asTaken, post: [post('drop-shadow', { distance: 0.03, opacity: 0.4 }), post('outline', { width: 0.016, gap: 0, color: '#FFFFFF' })] }),
  look('stipple-ink', 'stipple ink', 'stipple', { columns: 170 }, inks('#F5F1E8', '#14100E')),
  look('stipple-gold', 'stipple gold', 'stipple', { columns: 170, dot: 0.66 }, { ...inks('#0E1530', '#FFE7A8', '#C9962C'), adjust: { gamma: 1.2 } }),
  look('wood', 'woodcut', 'woodcut', { columns: 90 }, inks('#EDE3CC', '#17110D')),
  look('comic', 'C1', 'comic', { columns: 130, contour: 0.35 }, inks('#FFFFFF', '#000000')),
  look('comic-sticker', 'C2', 'comic', { columns: 130, contour: 0.35 }, { ...inks('#FFF1E0', '#1D1A39', '#E8505B'), post: [post('drop-shadow', { distance: 0.03, opacity: 0.4 }), post('outline', { width: 0.014, gap: 0, color: '#FFD23F' })] }),
  look('cut-blue', 'paper cut blue', 'paper-cut', { columns: 100, layers: 6 }, inks('#0B2545', '#EEF4ED', '#5C8DB8')),
  look('engraved-note', 'banknote', 'engraved', { columns: 130, weight: 1.15 }, { ...inks('#E8EBD8', '#0F3324'), adjust: { contrast: 0.2 }, post: [post('paper-texture', { amount: 0.4 })] }),
  look('scan-navy', 'scanline navy', 'scanlines', { columns: 110 }, inks('#102678', '#F7FAFF', '#95AAE6')),
  look('wave-ink', 'wave lines', 'wave-lines', { columns: 90, height: 0.4, weight: 1.45 }, paper),
  look('spiral-ink', 'spiral', 'spiral', { columns: 90, weight: 1.15 }, paper),
  look('flow-red', 'flow lines', 'flow-lines', { columns: 100, weight: 1.15 }, inks('#F6E9D8', '#7A1F1F')),
  look('contour-topo', 'topographic', 'contour-map', { columns: 90, levels: 9, weight: 1.6, tint: 0.85 }, inks('#0F2A22', '#FFF8E1', '#4FB58A')),
  look('rings', 'R1', 'concentric-rings', { columns: 120, gap: 0.08 }, truePhoto(night)),
  look('rings-ink', 'R2', 'concentric-rings', { columns: 110, gap: 0.1 }, inks('#F3EEE2', '#1B2A6B')),
  look('low-photo', 'low poly', 'low-poly', { columns: 52 }, truePhoto(night)),
  look('low-duo', 'L2', 'low-poly', { columns: 52 }, { ...truePhoto(night), backdrop: 'original', post: [post('duotone', { shadows: '#1B1464', lights: '#FF8E72' }, 'background')] }),
  look('glass', 'stained glass', 'stained-glass', { columns: 60 }, { ...truePhoto(night), post: [post('bloom', { strength: 0.25 })] }),
  look('tri-photo', 'triangles', 'triangles', { columns: 34, detail: 0.7 }, truePhoto('#1D1D22')),
  look('pack-photo', 'K1', 'circle-packing', { columns: 110, gap: 0.02 }, truePhoto(night)),
  look('pack-light', 'K2', 'circle-packing', { columns: 100, gap: 0.03 }, { ...inks('#FFF8EF', '#141B3A', '#E0484A'), adjust: { gamma: 0.75, contrast: 0.3 } }),
  look('hex-photo', 'honeycomb', 'hex-mosaic', { columns: 80, gap: 0.08 }, truePhoto(night)),
  look('voxel-photo', 'voxel cubes', 'voxel', { columns: 58, depth: 0.35 }, truePhoto('#E9E4DA')),
  look('bricks', 'toy bricks', 'toy-bricks', { columns: 68 }, truePhoto('#1F6FB2')),
  look('stitch', 'cross-stitch', 'cross-stitch', { columns: 90 }, truePhoto('#E4DBC4')),
  look('knit', 'knit sweater', 'knit', { columns: 90 }, { ...inks('#9E1B22', '#FFF6E8'), adjust: { contrast: 0.35 } }),
  look('beads', 'fuse beads', 'fuse-beads', { columns: 76, hole: 0.35, melt: 0.6 }, truePhoto('#FFFFFF')),
  look('tiles', 'tile mosaic', 'mosaic', { columns: 72 }, truePhoto('#2A2522')),
  look('oil', 'oil portrait', 'oil-paint', { columns: 70 }, { ...truePhoto('#2B2622'), post: [post('paper-texture', { amount: 0.3 })] }),
  look('oil-blur', 'painted over blur', 'oil-paint', { columns: 70 }, { ...truePhoto(night), backdrop: 'blurred' }),
  look('pencil', 'pencil sketch', 'pencil-sketch', { columns: 160 }, inks('#F5F1E8', '#2A2A33')),
  look('pencil-color', 'colored pencil', 'pencil-sketch', { columns: 160, shading: 0.8 }, truePhoto(cream)),
  look('hatch', 'H1', 'crosshatch', { columns: 75, wash: 0, weight: 1.7 }, { ...inks('#F1E4CB', '#1F0F06'), adjust: { gamma: 0.7, contrast: 0.3 } }),
  look('block-duo', 'duotone blocks', 'full-block', { columns: 130 }, inks('#23155B', '#FFE3D3', '#FF6F91')),
  look('x-vhs', 'video tape', 'half-block', { columns: 200 }, { ...truePhoto(night), backdrop: 'original', post: [post('vhs'), post('chromatic-aberration', { amount: 0.004 })] }),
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
