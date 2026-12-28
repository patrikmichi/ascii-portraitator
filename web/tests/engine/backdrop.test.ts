import { describe, expect, it } from 'vitest'
import { softened, type Bitmap } from '../../src/engine'

/** Black and white stripes, four of each across the picture. */
function stripes(width: number): Bitmap {
  const data = new Uint8ClampedArray(width * 100 * 4)
  for (let i = 0; i < width * 100; i++) {
    const tone = Math.floor(((i % width) * 8) / width) % 2 ? 255 : 0
    data.set([tone, tone, tone, 255], i * 4)
  }
  return { width, height: 100, data }
}

/** The steepest rise across a copy, in tones over one pixel of the picture it stands for. */
function steepness({ width, height, data }: Bitmap, picture: number): number {
  const row = Math.floor(height / 2) * width
  let most = 0
  for (let x = 0; x + 1 < width; x++) most = Math.max(most, Math.abs(data[(row + x + 1) * 4]! - data[(row + x) * 4]!))
  return (most * width) / picture
}

describe('a softened picture', () => {
  it.each([100, 3000])('of %d pixels gets softer with every step of the softness', (width) => {
    const picture = stripes(width)
    const edges = [0.05, 0.1, 0.25, 0.5, 1].map((softness) => steepness(softened(picture, softness), width))
    for (let i = 1; i < edges.length; i++) expect(edges[i], `step ${i}: ${edges}`).toBeLessThan(edges[i - 1]!)
  })

  it('keeps the size of a large picture while the blur is about a pixel, and no more than it needs', () => {
    const picture = stripes(4000)
    expect(softened(picture, 0.001).width).toBe(4000)
    expect(softened(picture, 0.005).width).toBe(4000)
    expect(softened(picture, 0.5).width).toBe(48)
    expect(softened(picture, 0.001, 2048).width).toBe(2048)
  })

  it('is nearly the picture itself at the least softness', () => {
    const picture = stripes(100)
    const { data } = softened(picture, 0.001)
    let most = 0
    for (let i = 0; i < data.length; i++) most = Math.max(most, Math.abs(data[i]! - picture.data[i]!))
    expect(most).toBeLessThan(8)
  })
})
