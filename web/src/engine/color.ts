import type { Bitmap } from './bitmap'
import { resample } from './sample'
import { shifted, type Intensity } from './tone'

export type Rgb = readonly [number, number, number]

export type ColorMode = 'palette' | 'photo' | 'photo-palette'

export const palettes = {
  'white-on-purple': { label: 'White on purple', background: '#2C0842', ink: '#F7FAFF', accent: '#BBA4D3' },
  'purple-on-white': { label: 'Purple on white', background: '#FFFFFF', ink: '#2C0842', accent: '#9E75BD' },
  'pink-on-white': { label: 'Pink on white', background: '#FFFFFF', ink: '#FF9292' },
  'purple-pink-on-white': { label: 'Purple and pink on white', background: '#FFFFFF', ink: '#2C0842', accent: '#FF9292' },
  navy: { label: 'Cool white on navy', background: '#102678', ink: '#F7FAFF', accent: '#95AAE6' },
  'soft-blue': { label: 'Navy on soft blue', background: '#DFECFF', ink: '#102678', accent: '#2563EF' },
  'royal-blue': { label: 'Cool white on royal blue', background: '#2563EF', ink: '#F7FAFF' },
  black: { label: 'Cool white on black', background: '#000000', ink: '#F7FAFF' },
} as const

const aliases = new Map([
  ['deep purple', '#2C0842'],
  ['soft pink', '#FF9292'],
  ['soft blue', '#DFECFF'],
  ['cool white', '#F7FAFF'],
  ['royal blue', '#2563EF'],
])

/** `#RRGGBB` for a hex color or a named palette color, undefined for anything else. */
export function normalizeColor(input: string): string | undefined {
  const value = input.trim().toLowerCase()
  const hex = /^#?([\da-f]{3}|[\da-f]{6})$/i.exec(aliases.get(value) ?? value)?.[1]
  if (!hex) return undefined
  const full = hex.length === 3 ? [...hex].map((digit) => digit + digit).join('') : hex
  return `#${full.toUpperCase()}`
}

export function rgb(color: string): Rgb {
  const value = Number.parseInt(color.slice(1), 16)
  return [value >> 16, (value >> 8) & 255, value & 255]
}

export const clamp = (value: number): number => Math.max(0, Math.min(1, value))

export const lumaOf = (r: number, g: number, b: number): number => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255

export const luma = ([r, g, b]: Rgb): number => lumaOf(r, g, b)

export function blend(low: Rgb, high: Rgb, amount: number): Rgb {
  const t = clamp(amount)
  return [
    Math.round(low[0] + (high[0] - low[0]) * t),
    Math.round(low[1] + (high[1] - low[1]) * t),
    Math.round(low[2] + (high[2] - low[2]) * t),
  ]
}

/** Median cut over a 64 × 64 copy of the image's opaque pixels. */
export function detectSwatches(image: Bitmap, count: number): Rgb[] {
  const { data } = resample(image, 64, 64)
  const colors: Rgb[] = []
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3]! >= 180) colors.push([data[i]!, data[i + 1]!, data[i + 2]!])
  }
  if (!colors.length) throw new Error('No visible subject colors to sample.')
  const boxes = [colors]
  while (boxes.length < count) {
    let best = { index: 0, channel: 0, score: 0 }
    for (const [index, box] of boxes.entries()) {
      for (let channel = 0; channel < 3; channel++) {
        let low = 255
        let high = 0
        for (const color of box) {
          low = Math.min(low, color[channel]!)
          high = Math.max(high, color[channel]!)
        }
        const score = (high - low) ** 2 * box.length
        if (score > best.score) best = { index, channel, score }
      }
    }
    if (!best.score) break
    const box = boxes.splice(best.index, 1)[0]!.sort((a, b) => a[best.channel]! - b[best.channel]!)
    const middle = Math.floor(box.length / 2)
    boxes.push(box.slice(0, middle), box.slice(middle))
  }
  return boxes.map(
    (box) =>
      [0, 1, 2].map((channel) => Math.round(box.reduce((sum, color) => sum + color[channel]!, 0) / box.length)) as [
        number,
        number,
        number,
      ],
  )
}

export function closestSwatch(color: Rgb, swatches: readonly Rgb[]): Rgb {
  let best = color
  let bestDistance = Infinity
  for (const swatch of swatches) {
    const distance = 2 * (color[0] - swatch[0]) ** 2 + 4 * (color[1] - swatch[1]) ** 2 + 3 * (color[2] - swatch[2]) ** 2
    if (distance < bestDistance) {
      best = swatch
      bestDistance = distance
    }
  }
  return best
}

export interface Colors {
  mode: ColorMode
  background: string
  ink: string
  accent?: string
}

export interface Painter {
  /** How strongly the style takes the picture; as it comes when missing. */
  intensity?: Intensity
  /** Whether marks are lighter than the background, so that bright parts of the photo get more of them. */
  lightInk: boolean
  /** Whether marks take the photo's colors, and not those of the recipe's palette. */
  photo: boolean
  /**
   * The color of a mark in a cell. In the palette mode it follows `strength` from background
   * through accent to ink. In the photo modes it is the cell's color, lightened by a positive
   * `tint` or darkened by a negative one and faded to the background by missing coverage.
   */
  paint(cell: Rgb, coverage: number, strength: number, tint?: number): Rgb
}

export function createPainter(colors: Colors, swatches: readonly Rgb[], intensity?: Intensity): Painter {
  const background = rgb(colors.background)
  const ink = rgb(colors.ink)
  const accent = colors.accent === undefined ? undefined : rgb(colors.accent)
  if (colors.mode === 'palette') {
    return {
      intensity,
      lightInk: luma(ink) > luma(background),
      photo: false,
      paint: (_cell, _coverage, strength) => {
        if (!accent) return blend(background, ink, strength)
        return strength <= 0.63 ? blend(background, accent, strength / 0.63) : blend(accent, ink, (strength - 0.63) / 0.37)
      },
    }
  }
  const shifts = intensity && (intensity.brightness !== 0 || intensity.contrast !== 0)
  return {
    intensity,
    lightInk: luma(background) < 0.5,
    photo: true,
    paint: (cell, coverage, _strength, tint = 0) => {
      // After the swatch is picked, which a shifted cell may well not change.
      const picked = closestSwatch(cell, swatches)
      const color = shifts
        ? (picked.map((channel) => Math.round(shifted(channel / 255, intensity) * 255)) as [number, number, number])
        : picked
      const toned = tint ? blend(color, tint > 0 ? [255, 255, 255] : [0, 0, 0], Math.abs(tint)) : color
      return blend(background, toned, coverage)
    },
  }
}
