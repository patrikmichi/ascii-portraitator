/** Colors as the picker moves them: hue, saturation and brightness. */

export interface Hsv {
  /** 0 to 360. */
  h: number
  /** 0 to 1, as is `v`. */
  s: number
  v: number
}

/** `#RRGGBB` to hue, saturation and brightness. A grey has no hue of its own, so it gets 0. */
export function hsvOf(hex: string): Hsv {
  const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255) as [number, number, number]
  const max = Math.max(r, g, b)
  const span = max - Math.min(r, g, b)
  const sector = !span ? 0 : max === r ? (g - b) / span : max === g ? (b - r) / span + 2 : (r - g) / span + 4
  return { h: (sector * 60 + 360) % 360, s: max ? span / max : 0, v: max }
}

export function hexOf({ h, s, v }: Hsv): string {
  const channel = (n: number) => {
    const k = (n + h / 60) % 6
    return Math.round(255 * v * (1 - s * Math.max(0, Math.min(k, 4 - k, 1))))
      .toString(16)
      .padStart(2, '0')
  }
  return `#${channel(5)}${channel(3)}${channel(1)}`.toUpperCase()
}

/** The last used colors with one more in front, each listed once. */
export const withRecent = (recent: readonly string[], color: string): string[] =>
  [color, ...recent.filter((each) => each !== color)].slice(0, 8)
