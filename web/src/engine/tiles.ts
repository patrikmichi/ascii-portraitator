export interface Tile {
  x: number
  y: number
  width: number
  height: number
}

/** The pieces an image is drawn in, at most `size` on each edge. */
export function planTiles(width: number, height: number, size: number): Tile[] {
  const tiles: Tile[] = []
  for (let y = 0; y < height; y += size) {
    for (let x = 0; x < width; x += size) {
      tiles.push({ x, y, width: Math.min(size, width - x), height: Math.min(size, height - y) })
    }
  }
  return tiles
}

/**
 * Pixels a tile needs around it for passes that read neighbors one after another. Each reach
 * is a share of `unit`, the image's longest edge; one more pixel covers interpolation.
 */
export function margin(reaches: readonly number[], unit: number): number {
  return reaches.reduce((sum, reach) => sum + (reach > 0 ? Math.ceil(reach * unit) + 1 : 0), 0)
}

/**
 * Where a chain of steps, each with the reaches of its passes, is cut into renderings of their
 * own, so that what a rendering needs around a tile stays within `limit` pixels wherever its
 * steps allow it. Each index is the first step of a rendering after the first.
 */
export function cuts(steps: readonly (readonly number[])[], unit: number, limit: number): number[] {
  const starts: number[] = []
  let reaches: number[] = []
  steps.forEach((step, i) => {
    if (margin(reaches, unit) > 0 && margin([...reaches, ...step], unit) > limit) {
      starts.push(i)
      reaches = []
    }
    reaches.push(...step)
  })
  return starts
}
