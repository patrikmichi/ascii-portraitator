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
const night = '#101014'
/** Skin keeps the color it has in the photo: automatic exposure would lift dark skin far toward light. */
const asTaken = { auto: false }
const truePhoto = (background: string) => ({ ...photo(background), adjust: asTaken })

export const looks: readonly Look[] = [
  look('a-classic', 'Classic ASCII', 'ascii', { columns: 100 }, { ...noir, adjust: { contrast: 0.2, gamma: 1.2 }, post: [post('bloom', { strength: 0.35, threshold: 0.2, radius: 0.008 })] }),
  look('a-phosphor', 'Green terminal', 'ascii', { columns: 100 }, { ...inks('#031008', '#D8FFE2', '#3BD672'), adjust: { gamma: 1.2 }, post: [post('bloom', { strength: 0.45, threshold: 0.3 }), post('crt', { intensity: 0.4 })] }),
  look('a-colorblocks', 'Color block ASCII', 'ascii', { columns: 150, set: 'blocks' }, truePhoto(night)),
  look('br-cyan', 'Braille cyan', 'braille', { columns: 100, dot: 0.45 }, inks('#051826', '#E6FBFF', '#2EC4D6')),
  look('br-ink', 'Braille on white', 'braille', { columns: 110, dot: 0.46 }, inks('#FFFFFF', '#111111')),
  look('h-color', 'Half block color', 'half-block', { columns: 120 }, truePhoto(night)),
  look('px-pop', 'Pixel punctuation', 'pixel', { columns: 100 }, { ...inks('#160E2E', '#FFF3A6', '#FF3D7F'), adjust: { contrast: 0.3 } }),
  look('d-handheld', 'Handheld green', 'dither', { columns: 130, tones: 4 }, inks('#0F380F', '#E0F8CF', '#86C06C')),
  look('d-atkinson', '1-bit desktop', 'dither', { columns: 220, tones: 2, algorithm: 'atkinson' }, inks('#FFFFFF', '#111111')),
  look('d-color', 'Dither color', 'dither', { columns: 170, tones: 3, algorithm: 'blue-noise' }, { ...swatches(night, 16), adjust: asTaken }),
  look('d-sepia', 'Sepia dither', 'dither', { columns: 200, tones: 4, algorithm: 'floyd-steinberg' }, inks('#2B1D12', '#F6E7CB', '#B08A5A')),
  look('led-amber', 'LED amber', 'led', { columns: 90 }, inks('#0C0804', '#FFE3A1', '#F2960C')),
  look('led-ice', 'LED ice', 'led', { columns: 100 }, inks('#04101A', '#E8FAFF', '#1FB6FF')),
  look('ht-sun', 'Halftone sunshine', 'halftone', { columns: 90, dot: 0.62 }, inks('#FFD84D', '#1B1233')),
  look('ht-color', 'Halftone color', 'halftone', { columns: 110, dot: 0.7 }, truePhoto('#FFFFFF')),
  look('cmyk', 'Navy rosette print', 'cmyk-halftone', { columns: 110 }, { ...inks('#EEF0F2', '#102A43'), post: [post('paper-texture', { amount: 0.35 })] }),
  look('riso', 'Risograph', 'risograph', { columns: 140, offset: 0.4 }, inks('#F4EFE2', '#1B2A6B', '#FF5C6C')),
  look('riso-sun', 'Orange riso', 'risograph', { columns: 140, offset: 0.4 }, inks('#FFF4D6', '#0F4C81', '#FF7A00')),
  look('poster-screen', 'Screenprint', 'poster-ink', { columns: 220, tones: 4 }, inks('#F2E8D5', '#14213D', '#D1495B')),
  look('poster-sticker', 'Poster sticker', 'poster-ink', { columns: 260, tones: 7 }, { ...swatches('#2EC4B6', 12), adjust: asTaken, post: [post('drop-shadow', { distance: 0.03, opacity: 0.4 }), post('outline', { width: 0.016, gap: 0, color: '#FFFFFF' })] }),
  look('stipple-gold', 'Stipple gold', 'stipple', { columns: 170, dot: 0.66 }, { ...inks('#0E1530', '#FFE7A8', '#C9962C'), adjust: { gamma: 1.2 } }),
  look('wood', 'Woodcut', 'woodcut', { columns: 90 }, inks('#EDE3CC', '#17110D')),
  look('comic', 'Comic ink', 'comic', { columns: 130, contour: 0.35 }, inks('#FFFFFF', '#000000')),
  look('comic-sticker', 'Comic sticker', 'comic', { columns: 130, contour: 0.35 }, { ...inks('#FFF1E0', '#1D1A39', '#E8505B'), post: [post('drop-shadow', { distance: 0.03, opacity: 0.4 }), post('outline', { width: 0.014, gap: 0, color: '#FFD23F' })] }),
  look('engraved-note', 'Banknote', 'engraved', { columns: 130, weight: 1.15 }, { ...inks('#E8EBD8', '#0F3324'), adjust: { contrast: 0.2 }, post: [post('paper-texture', { amount: 0.4 })] }),
  look('scan-navy', 'Scanline navy', 'scanlines', { columns: 110 }, inks('#102678', '#F7FAFF', '#95AAE6')),
  look('spiral-ink', 'Spiral', 'spiral', { columns: 90, weight: 1.15 }, paper),
  look('flow-red', 'Flow lines', 'flow-lines', { columns: 100, weight: 1.15 }, inks('#F6E9D8', '#7A1F1F')),
  look('contour-topo', 'Topographic', 'contour-map', { columns: 90, levels: 9, weight: 1.6, tint: 0.85 }, inks('#0F2A22', '#FFF8E1', '#4FB58A')),
  look('rings-ink', 'Record rings', 'concentric-rings', { columns: 110, gap: 0.1 }, inks('#F3EEE2', '#1B2A6B')),
  look('low-duo', 'Low poly duotone', 'low-poly', { columns: 52 }, { ...truePhoto(night), backdrop: 'original', post: [post('duotone', { shadows: '#1B1464', lights: '#FF8E72' }, 'background')] }),
  look('glass', 'Stained glass', 'stained-glass', { columns: 60 }, { ...truePhoto(night), post: [post('bloom', { strength: 0.25 })] }),
  look('tri-photo', 'Triangles', 'triangles', { columns: 34, detail: 0.7 }, truePhoto('#1D1D22')),
  look('hex-photo', 'Honeycomb', 'hex-mosaic', { columns: 80, gap: 0.08 }, truePhoto(night)),
  look('bricks', 'Toy bricks', 'toy-bricks', { columns: 68 }, truePhoto('#1F6FB2')),
  look('beads', 'Fuse beads', 'fuse-beads', { columns: 76, hole: 0.35, melt: 0.6 }, truePhoto('#FFFFFF')),
  look('beads-ember', 'Ember beads', 'fuse-beads', { columns: 76, hole: 0.35, melt: 0.5 }, inks('#111827', '#FDF6B2', '#F97316')),
  look('knit-color', 'Knit', 'knit', { columns: 90 }, truePhoto('#2A3550')),
  look('knit-wool', 'Wool knit', 'knit', { columns: 80 }, inks('#7A1F2B', '#F6EBD9', '#D98C6A')),
  look('stitch', 'Cross-stitch', 'cross-stitch', { columns: 96 }, truePhoto('#E9E1CF')),
  look('mosaic-tiles', 'Tile mosaic', 'mosaic', { columns: 88, gap: 0.1 }, truePhoto('#2B2724')),
  look('voxel-candy', 'Candy cubes', 'voxel', { columns: 70, depth: 0.3 }, inks('#23155B', '#FFE3D3', '#FF6F91')),
  look('oil-blur', 'Painted over blur', 'oil-paint', { columns: 70 }, { ...truePhoto(night), backdrop: 'blurred' }),
  look('pencil', 'Pencil sketch', 'pencil-sketch', { columns: 160 }, inks('#F5F1E8', '#2A2A33')),
  look('block-duo', 'Duotone blocks', 'full-block', { columns: 130 }, inks('#23155B', '#FFE3D3', '#FF6F91')),
  look('thermal', 'Thermal camera', 'pixel', { columns: 120 }, { ...noir, post: [post('heat-map')] }),
  look('sorted', 'Pixel sorted', 'pixel', { columns: 150 }, { ...truePhoto(night), post: [post('pixel-sort')] }),
  look('mirrors', 'Kaleidoscope', 'halftone', { columns: 100, dot: 0.66 }, { ...inks('#120B2E', '#FFE3D3', '#FF6F91'), post: [post('kaleidoscope')] }),
  look('afterimage', 'Afterimage', 'ascii', { columns: 110 }, { ...inks('#0B1020', '#F4F1E8', '#7C8CFF'), post: [post('echo')] }),
  look('marbled', 'Marbled ink', 'engraved', { columns: 130, weight: 1.15 }, { ...paper, post: [post('liquid')] }),
  look('ribbed', 'Behind fluted glass', 'dither', { columns: 150, tones: 3, algorithm: 'blue-noise' }, { ...swatches(night, 16), adjust: asTaken, post: [post('fluted-glass')] }),
  look('anamorphic', 'Light streaks', 'led', { columns: 100 }, { ...inks('#05060A', '#EAF4FF', '#4C8DFF'), post: [post('light-streaks', { angle: 0, length: 0.22 })] }),
  look('projection', 'Hologram', 'ascii', { columns: 120 }, { ...inks('#05100F', '#E8FFFC', '#45F0E0'), post: [post('hologram')] }),
]

/** A look set moving. `post` effects it has keep their other settings, and those it lacks are added. */
function moving(
  id: string,
  name: string,
  of: string,
  { post: added = [], ...changes }: Changes & { post?: readonly ReturnType<typeof post>[] },
): Look {
  const { recipe } = looks.find((each) => each.id === of)!
  const found = (step: { id: string }) => added.find((each) => each.id === step.id)
  const steps = [
    ...recipe.post.map((step) => ({ ...step, params: { ...step.params, ...found(step)?.params } })),
    ...added.filter((step) => !recipe.post.some(({ id }) => id === step.id)),
  ]
  return { id, name, recipe: parseRecipe({ ...recipe, post: steps, ...changes }) }
}

const moved = (id: string, params: Changes = {}, seconds = 3) => ({ motion: { seconds, effects: [{ id, params }] } })

/** Looks that move, each in a seamless loop. */
export const motions: readonly Look[] = [
  moving('m-shimmer', 'Shimmering ASCII', 'a-classic', moved('shimmer')),
  moving('m-terminal', 'Rolling terminal', 'a-phosphor', { post: [post('crt', { rate: 0.66 })] }),
  moving('m-braille', 'Appearing Braille', 'br-cyan', moved('reveal', { rate: 0.25, order: 'down', hold: 0.5 }, 4)),
  moving('m-rain', 'Code rain', 'a-phosphor', { style: { id: 'falling-code', params: { columns: 90, rate: 0.66 } } }),
  moving('m-signal', 'Broken signal', 'projection', { post: [post('glitch', { rate: 6, density: 0.15 })] }),
  moving('m-tape', 'Old tape', 'd-sepia', { post: [post('vhs', { rate: 12, amount: 0.6 })] }),
  moving('m-wave', 'Sunshine wave', 'ht-sun', { post: [post('wave', { rate: 0.66, amount: 0.008 })] }),
  moving('m-film', 'Film light', 'd-color', { post: [post('light-leak', { rate: 0.33, amount: 0.55 }), post('grain', { rate: 12, amount: 0.18 })] }),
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

/** How far apart two colors are at least, of 441, for one to stand out on the other. */
const distinct = 120
const apart = (one: string, other: string) => {
  const to = rgb(other)
  return Math.hypot(...rgb(one).map((value, i) => value - to[i]!))
}

/**
 * A variation of a look: another palette, a little more or less detail and one post effect added
 * or changed. In the photo color modes only the background changes, so that skin keeps its color.
 * A photo backdrop hides the background, so with a `cutout`, which tells the two apart, the effect
 * there is a duotone of the backdrop. A dark ground stays dark, unless an outline would vanish on it.
 * The same look, seed and cutout give the same recipe.
 */
export function shuffle({ recipe }: Look, seed: number, cutout: boolean): Recipe {
  const random = (salt: number) => hash(seed, salt, 0)
  const pick = <T>(list: readonly T[], salt: number): T => list[Math.floor(random(salt) * list.length)]!
  const { style, color } = recipe

  const light = color.mode === 'palette' ? luma(rgb(color.ink)) : 0.5
  const own = luma(rgb(color.background)) < light ? 'dark' : 'light'
  const outline = recipe.post.find(({ id }) => id === 'outline')?.params.color as string | undefined
  const fitting = (ground: keyof typeof palettes) =>
    palettes[ground].filter(
      ([each]) => each !== color.background && (!outline || apart(each, outline) >= distinct),
    )
  const ground = fitting(own).length ? own : own === 'dark' ? 'light' : 'dark'
  const [background, ink, accent] = pick(fitting(ground), 1)

  const limits = registry.styles.find(({ id }) => id === style.id)!.params.find(({ id }) => id === 'columns')!
  const { min, max } = limits as { min: number; max: number }
  const from = style.params.columns as number
  const dense = Math.max(min, Math.min(max, Math.round(from * (0.9 + 0.25 * random(2)))))
  const columns = dense !== from ? dense : from < max ? from + 1 : from - 1

  const change = (): PostStep => {
    if (cutout && (recipe.backdrop === 'original' || recipe.backdrop === 'blurred')) {
      return { id: 'duotone', scope: 'background', params: { shadows: background, lights: accent ?? ink } }
    }
    const [id, param, low, high] = pick(changes[ground], 3)
    const found = recipe.post.find((step) => step.id === id)
    const value = low + (high - low) * random(4)
    return { id, scope: found?.scope ?? 'all', params: { ...found?.params, [param]: value } }
  }
  const step = change()

  return parseRecipe({
    ...recipe,
    style: { id: style.id, params: { ...style.params, columns } },
    color: color.mode === 'palette' ? { ...color, background, ink, accent } : { ...color, background },
    post: [...recipe.post.filter(({ id }) => id !== step.id), step],
  })
}
