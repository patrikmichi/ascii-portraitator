/** Whether the artwork stands out from the background chosen for it, and what would make it. */
import { groundOf, rgb, type Recipe } from '../../engine'

/** Contrast as WCAG counts it, below which the artwork is hard to make out. */
const least = 2

/** A channel of 0 to 255 as the light it gives, and back. */
const linear = (channel: number) => {
  const value = channel / 255
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
}
/** `linear` of every value a pixel can have, which a picture's every pixel is looked up in. */
const lights = Float64Array.from({ length: 256 }, (_, channel) => linear(channel))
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
    sum += (0.2126 * lights[data[i]!]! + 0.7152 * lights[data[i + 1]!]! + 0.0722 * lights[data[i + 2]!]!) * share
    total += share
  }
  return total ? sum / total : undefined
}

/** Channels of 0 to 1, as the pixels are mixed. */
type Tint = readonly [number, number, number]

const tint = (color: string) => rgb(color).map((channel) => channel / 255) as unknown as Tint
/** The gray that looks this bright. */
const gray = (light: number): Tint => {
  const channel = encoded(light) / 255
  return [channel, channel, channel]
}
const light = ([red, green, blue]: Tint) => luminance(red * 255, green * 255, blue * 255)
const contrast = (one: number, other: number) => (Math.max(one, other) + 0.05) / (Math.min(one, other) + 0.05)

/** One channel of the artwork over the backdrop, mixed as the renderer does. */
function blended(blend: Recipe['blend'], under: number, over: number): number {
  if (blend === 'multiply') return under * over
  if (blend === 'screen') return under + over - under * over
  if (blend === 'overlay') return under <= 0.5 ? 2 * under * over : 1 - 2 * (1 - under) * (1 - over)
  if (blend === 'soft-light') {
    if (over <= 0.5) return under - (1 - 2 * over) * under * (1 - under)
    const lifted = under <= 0.25 ? ((16 * under - 12) * under + 4) * under : Math.sqrt(under)
    return under + (2 * over - 1) * (lifted - under)
  }
  if (blend === 'color-dodge') return under === 0 ? 0 : over >= 1 ? 1 : Math.min(1, under / (1 - over))
  return blend === 'difference' ? Math.abs(under - over) : over
}

/** How much the artwork stands out where it lies on this color of the background. */
function standing({ blend, styleOpacity }: Recipe, front: Tint, ground: Tint): number {
  const seen = ground.map((under, i) => under + (blended(blend, under, front[i]!) - under) * styleOpacity)
  return contrast(light(seen as unknown as Tint), light(ground))
}

/** What the artwork and the background are made of, where the recipe does not say it itself. */
export interface Tones {
  /** How bright the person is, which gives the artwork its colors where the photo does. */
  subject?: number | undefined
  /** How bright the user's own background picture is. */
  picture?: number | undefined
  /** Whether that picture, shown whole, leaves bands beside it: its shape is not the artwork's. */
  bands?: boolean | undefined
}

/** The steps a gradient is looked at in. */
const stops = 20

/** The background's colors behind the artwork, none where it is not judged. */
function groundsOf(recipe: Recipe, { picture, bands }: Tones): Tint[] {
  const { backdrop, color, backdropColor, backdropGradient, backdropOpacity, backdropPicture } = recipe
  const under = tint(groundOf(recipe))
  const mixed = (from: Tint, to: Tint, share: number) => from.map((each, i) => each + (to[i]! - each) * share) as unknown as Tint
  // A backdrop that is faded shows the ground through it.
  const faded = (ground: Tint) => mixed(under, ground, backdropOpacity)
  if (backdrop === 'color') return [faded(tint(backdropColor))]
  if (backdrop === 'gradient') {
    // Two colors that both stand out can have one between them that does not.
    const [from, to] = [tint(backdropGradient.from), tint(backdropGradient.to)]
    return Array.from({ length: stops + 1 }, (_, i) => faded(mixed(from, to, i / stops)))
  }
  // A picture shown whole leaves the ground in the bands beside it.
  if (backdrop === 'picture' && picture !== undefined) return [faded(gray(picture)), ...(backdropPicture.fit === 'contain' && bands !== false ? [under] : [])]
  // Colors taken from the photo over the look's own color are as the look was made.
  return (backdrop === 'palette' || backdrop === 'picture') && color.mode === 'palette' ? [under] : []
}

/** What colors the artwork: the ink, or the person where the photo gives the colors. */
const frontOf = ({ color }: Recipe, { subject }: Tones): Tint | undefined =>
  color.mode === 'palette' ? tint(color.ink) : subject === undefined ? undefined : gray(subject)

const clear = (recipe: Recipe, tones: Tones) => {
  const front = frontOf(recipe, tones)
  return !front || groundsOf(recipe, tones).every((ground) => standing(recipe, front, ground) >= least)
}

/** A color `share` of the way to black or white. */
const towards = (color: string, end: number, share: number) =>
  `#${rgb(color)
    .map((channel) => Math.round(channel + (end - channel) * share).toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase()}`

type Change = (now: Recipe) => Recipe

/** With another color under the backdrop: the look's own, unless one was kept apart from it. */
const grounded = (now: Recipe, ground: string): Recipe =>
  now.ground === undefined ? { ...now, color: { ...now.color, background: ground } } : { ...now, ground }

/**
 * Where the artwork is hard to make out against its background, says so, with the change that
 * makes it clear when there is one. The user's own picture stays and is faded; otherwise the ink
 * changes, where the recipe chooses it and one color will do, and else the background, no further
 * than needed.
 */
export function contrastProblem(recipe: Recipe, tones: Tones): { fix?: Change } | undefined {
  const front = frontOf(recipe, tones)
  if (!front || clear(recipe, tones)) return

  if (recipe.color.mode === 'palette' && recipe.backdrop !== 'picture') {
    const grounds = groundsOf(recipe, tones)
    const least = (ink: string) => Math.min(...grounds.map((ground) => standing(recipe, tint(ink), ground)))
    const ink = least('#FFFFFF') >= least('#000000') ? '#FFFFFF' : '#000000'
    const inked: Change = (now) => ({ ...now, color: { ...now.color, ink, ...(now.color.accent && { accent: ink }) } })
    if (clear(inked(recipe), tones)) return { fix: inked }
  }

  // Black or white, first the one the artwork stands out from as it is.
  const ends = contrast(light(front), 0) >= contrast(light(front), 1) ? [0, 255] : [255, 0]
  const at = (end: number, share: number): Change => (now) => {
    const behind = towards('#808080', end, 1)
    if (now.backdrop === 'picture') {
      // Faded, the picture shows the look's color, which is black or white for that.
      const opacity = Math.round(now.backdropOpacity * (1 - share) * 100) / 100
      return { ...grounded(now, behind), backdropOpacity: opacity }
    }
    if (now.backdrop === 'palette') {
      return grounded(now, towards(groundOf(now), end, share))
    }
    const { from, to } = now.backdropGradient
    return {
      ...(now.backdropOpacity < 1 ? grounded(now, behind) : now),
      ...(now.backdrop === 'color' && { backdropColor: towards(now.backdropColor, end, share) }),
      ...(now.backdrop === 'gradient' && {
        backdropGradient: { ...now.backdropGradient, from: towards(from, end, share), to: towards(to, end, share) },
      }),
    }
  }
  for (let step = 0; step <= 100; step++) {
    for (const end of ends) if (clear(at(end, step / 100)(recipe), tones)) return { fix: at(end, step / 100) }
  }
  // The blend mode or a faint style leaves nothing of it, whatever the colors.
  return {}
}
