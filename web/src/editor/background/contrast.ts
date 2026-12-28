/** Whether the artwork stands out from the background chosen for it, and what would make it. */
import { rgb, type Recipe } from '../../engine'

/** Contrast as WCAG counts it, below which the artwork is hard to make out. */
const least = 2

/** A channel of 0 to 255 as the light it gives, and back. */
const linear = (channel: number) => {
  const value = channel / 255
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
}
const encoded = (light: number) => 255 * (light <= 0.0031308 ? light * 12.92 : 1.055 * light ** (1 / 2.4) - 0.055)

/** How bright a color looks, 0 to 1, from channels of 0 to 255. */
export function luminance(red: number, green: number, blue: number): number {
  return 0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue)
}

/** The average of a picture's pixels, each counting by its alpha and by `weight` of its place. */
export function meanLuminance({ data }: { data: Uint8ClampedArray }, weight?: Uint8Array): number | undefined {
  let sum = 0
  let total = 0
  for (let i = 0; i < data.length; i += 4) {
    const share = data[i + 3]! * (weight ? weight[i / 4]! : 255)
    sum += luminance(data[i]!, data[i + 1]!, data[i + 2]!) * share
    total += share
  }
  return total ? sum / total : undefined
}

const of = (color: string) => luminance(...rgb(color))
const contrast = (one: number, other: number) => (Math.max(one, other) + 0.05) / (Math.min(one, other) + 0.05)
/** White or black, whichever stands out more from all of these. */
const against = (grounds: readonly number[]) =>
  Math.min(...grounds.map((ground) => contrast(1, ground))) >= Math.min(...grounds.map((ground) => contrast(0, ground)))
    ? '#FFFFFF'
    : '#000000'

/** What the artwork and the background are made of, where the recipe does not say it itself. */
export interface Tones {
  /** How bright the person is, which gives the artwork its colors where the photo does. */
  subject?: number | undefined
  /** How bright the user's own background picture is. */
  picture?: number | undefined
}

/** How bright each of the background's colors is behind the artwork, none where it is not judged. */
function groundsOf({ backdrop, color, backdropColor, backdropGradient, backdropOpacity }: Recipe, { picture }: Tones): number[] {
  const under = of(color.background)
  // A backdrop that is faded shows the look's color through it, mixed as the pixels are.
  const faded = (ground: number) => {
    const from = encoded(under)
    return linear(from + (encoded(ground) - from) * backdropOpacity)
  }
  if (backdrop === 'color') return [faded(of(backdropColor))]
  if (backdrop === 'gradient') return [faded(of(backdropGradient.from)), faded(of(backdropGradient.to))]
  if (backdrop === 'picture' && picture !== undefined) return [faded(picture)]
  // Colors taken from the photo over the look's own color are as the look was made.
  return (backdrop === 'palette' || backdrop === 'picture') && color.mode === 'palette' ? [under] : []
}

const clear = (recipe: Recipe, front: number, tones: Tones) =>
  groundsOf(recipe, tones).every((ground) => contrast(front, ground) >= least)

/** A color `share` of the way to black or white. */
const towards = (color: string, end: number, share: number) =>
  `#${rgb(color)
    .map((channel) => Math.round(channel + (end - channel) * share).toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase()}`

/**
 * Where the artwork is hard to make out against its background, the change that makes it clear.
 * The user's own picture stays and is faded; otherwise the ink changes, where the recipe chooses
 * it and one color will do, and else the background, no further than needed.
 */
export function contrastFix(recipe: Recipe, tones: Tones): ((now: Recipe) => Recipe) | undefined {
  const front = recipe.color.mode === 'palette' ? of(recipe.color.ink) : tones.subject
  if (front === undefined || clear(recipe, front, tones)) return

  if (recipe.color.mode === 'palette' && recipe.backdrop !== 'picture') {
    const ink = against(groundsOf(recipe, tones))
    const inked = (now: Recipe) => ({ ...now, color: { ...now.color, ink, ...(now.color.accent && { accent: ink }) } })
    if (clear(inked(recipe), of(ink), tones)) return inked
  }

  // Black or white, whichever the artwork stands out from.
  const end = contrast(front, 0) >= contrast(front, 1) ? 0 : 255
  const behind = towards('#808080', end, 1)
  const at = (share: number) => (now: Recipe): Recipe => {
    if (now.backdrop === 'picture') {
      // Faded, the picture shows the look's color, which is black or white for that.
      const opacity = Math.round(now.backdropOpacity * (1 - share) * 100) / 100
      return { ...now, color: { ...now.color, background: behind }, backdropOpacity: opacity }
    }
    const { from, to } = now.backdropGradient
    return {
      ...now,
      ...(now.backdropOpacity < 1 && { color: { ...now.color, background: behind } }),
      ...(now.backdrop === 'color' && { backdropColor: towards(now.backdropColor, end, share) }),
      ...(now.backdrop === 'gradient' && {
        backdropGradient: { ...now.backdropGradient, from: towards(from, end, share), to: towards(to, end, share) },
      }),
    }
  }
  for (let step = 0; step <= 100; step++) {
    if (clear(at(step / 100)(recipe), front, tones)) return at(step / 100)
  }
}
