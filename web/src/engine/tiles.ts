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
 * The margin on each axis. An axis in one piece has its borders at the image's, where reads
 * are clamped anyway, and a margin there could exceed the largest texture.
 */
export function margins(width: number, height: number, size: number, around: number): { x: number; y: number } {
  return { x: width > size ? around : 0, y: height > size ? around : 0 }
}
