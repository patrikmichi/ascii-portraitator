/** Whether the artwork stands out from the background chosen for it, and what would make it. */
import { rgb, type Recipe } from '../../engine'

/** Contrast as WCAG counts it, below which the artwork is hard to make out. */
const least = 2

/** How bright a color looks, 0 to 1, from channels of 0 to 255. */
export function luminance(red: number, green: number, blue: number): number {
  const [r, g, b] = [red, green, blue].map((channel) => {
    const value = channel / 255
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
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

/**
 * Where the artwork is hard to make out against its background, the change that makes it clear:
 * the ink, where the recipe chooses it, and otherwise the background.
 */
export function contrastFix(recipe: Recipe, { subject, picture }: Tones): ((now: Recipe) => Recipe) | undefined {
  const { backdrop, color, backdropGradient, backdropColor, backdropOpacity } = recipe
  const inked = color.mode === 'palette'
  const under = of(color.background)
  // A backdrop that is faded shows the look's color through it.
  const faded = (ground: number) => under + (ground - under) * backdropOpacity
  const grounds =
    backdrop === 'color' ? [faded(of(backdropColor))]
    : backdrop === 'gradient' ? [faded(of(backdropGradient.from)), faded(of(backdropGradient.to))]
    : backdrop === 'picture' && picture !== undefined ? [faded(picture)]
    // Colors taken from the photo over the look's own color are as the look was made.
    : (backdrop === 'palette' || backdrop === 'picture') && inked ? [under]
    : []
  const front = inked ? of(color.ink) : subject
  if (front === undefined || !grounds.some((ground) => contrast(front, ground) < least)) return

  if (inked) {
    const ink = against(grounds)
    if (grounds.every((ground) => contrast(of(ink), ground) >= least)) {
      return (now) => ({ ...now, color: { ...now.color, ink, ...(now.color.accent && { accent: ink }) } })
    }
  }
  // No one color stands out from all of the background, or the artwork's colors are the photo's.
  const ground = inked ? against([front]) : contrast(front, 0) >= contrast(front, 1) ? '#000000' : '#FFFFFF'
  return (now) => ({
    ...now,
    backdrop: now.backdrop === 'picture' ? 'color' : now.backdrop,
    backdropColor: ground,
    backdropGradient: { ...now.backdropGradient, from: ground, to: ground },
    backdropOpacity: 1,
    ...(now.backdrop === 'palette' && { color: { ...now.color, background: ground } }),
  })
}
