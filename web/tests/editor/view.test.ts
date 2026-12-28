import { describe, expect, it } from 'vitest'
import { compareClips, fitted, maxZoom, minZoom, panned, place, sharpPlace, stepped, visiblePart, zoomedAt, drawnEnough } from '../../src/editor/view'

const picture = { width: 2000, height: 1000 }
const box = { width: 1000, height: 800 }

describe('the view of the stage', () => {
  it('fits the picture and centers it at first', () => {
    expect(place(fitted, picture, box)).toEqual({ zoom: 0.5, width: 1000, height: 500, left: 0, top: 150, movable: false })
  })

  it('steps through the zoom levels and stops at 10% and 800%', () => {
    expect(stepped(0.47, 1)).toBe(0.5)
    expect(stepped(0.5, -1)).toBe(0.33)
    expect(stepped(maxZoom, 1)).toBe(maxZoom)
    expect(stepped(minZoom, -1)).toBe(minZoom)
  })

  it('keeps the point under the pointer where it is while zooming', () => {
    const point = { x: 250, y: 400 }
    const before = place(fitted, picture, box)
    const after = place(zoomedAt(fitted, 2, point, picture, box), picture, box)
    expect((point.x - after.left) / after.width).toBeCloseTo((point.x - before.left) / before.width)
    expect((point.y - after.top) / after.height).toBeCloseTo((point.y - before.top) / before.height)
    expect(after.zoom).toBe(2)
  })

  it('moves a zoomed picture no further than its edges, and back at once', () => {
    const zoomed = { zoom: 1, at: { x: 0.5, y: 0.5 } }
    const far = panned(zoomed, 10_000, 10_000, picture, box)
    expect(place(far, picture, box)).toMatchObject({ left: 0, top: 0 })
    expect(place(panned(far, -10, -10, picture, box), picture, box)).toMatchObject({ left: -10, top: -10 })
    expect(panned(fitted, 50, 50, picture, box)).toBe(fitted)
  })

  it('tells which part is on the stage', () => {
    const placed = place({ zoom: 1, at: { x: 0.5, y: 0.5 } }, picture, box)
    expect(visiblePart(placed, box)).toEqual({ x: 500, y: 100, width: 1000, height: 800 })
    expect(visiblePart(place(fitted, picture, box), box)).toEqual({ x: 0, y: 0, width: 1000, height: 500 })
  })
})

it('cuts the picture away exactly under its sharp part, on whole screen pixels', () => {
  const { style, hole } = sharpPlace({ x: 101, y: 0, width: 333, height: 500 }, { width: 1000, height: 500 }, { width: 737.4, height: 368.7 }, 1.5)
  const { left, top, width, height } = style
  for (const edge of [left, top, left + width, top + height]) expect(edge * 1.5).toBeCloseTo(Math.round(edge * 1.5), 8)
  expect(hole).toContain(`0 0, ${left}px ${top}px, ${left}px ${top + height}px, ${left + width}px ${top + height}px`)
  expect(hole.startsWith('polygon(evenodd, ')).toBe(true)
})

it('shows the artwork only on the After side of the comparison', () => {
  expect(compareClips(120)).toEqual({ photo: 'inset(0 calc(100% - 120px) 0 0)', artwork: 'inset(0 0 0 120px)' })
})

describe('a rendering the canvas already has', () => {
  const [photo, recipe] = [{}, {}]
  const drawn = { photo, recipe, size: 1000 }

  it('serves the same picture in as few pixels or fewer', () => {
    expect(drawnEnough(drawn, { photo, recipe, size: 1000 })).toBe(true)
    expect(drawnEnough(drawn, { photo, recipe, size: 700 })).toBe(true)
  })

  it('does not serve more pixels, another picture, or a first one', () => {
    expect(drawnEnough(drawn, { photo, recipe, size: 1001 })).toBe(false)
    expect(drawnEnough(drawn, { photo: {}, recipe, size: 700 })).toBe(false)
    expect(drawnEnough(drawn, { photo, recipe: {}, size: 700 })).toBe(false)
    expect(drawnEnough(undefined, drawn)).toBe(false)
  })
})
