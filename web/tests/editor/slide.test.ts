import { describe, expect, it } from 'vitest'
import { between, fading } from '../../src/editor/slide'

const box = (left: number, top: number, width: number, height: number) => ({ left, top, width, height })

describe('the movement from an old place to a new one', () => {
  const from = box(77, 100, 999, 666)
  const to = box(333, 180, 743, 495)

  /** Where the new place is drawn under a transform applied about the element's corner. */
  const drawn = (transform: string, origin: { left: number; top: number }) => {
    const [x, y, sx = 1, sy = 1] = transform.match(/-?[\d.]+/g)!.map(Number)
    return box(origin.left + x! + sx * (to.left - origin.left), origin.top + y! + sy * (to.top - origin.top), to.width * sx, to.height * sy)
  }

  it('starts a moved element on its old rectangle, wherever its corner is', () => {
    for (const origin of [to, { left: 305, top: 52 }]) {
      const at = drawn(between('move', from, to, origin), origin)
      for (const side of ['left', 'top', 'width', 'height'] as const) expect(at[side]).toBeCloseTo(from[side])
    }
  })

  it('shifts by the left edge, or by the middle, without scaling', () => {
    expect(between('shift', from, to, to)).toBe('translate(-256px, -80px)')
    expect(between('center', box(100, 0, 200, 10), box(150, 0, 300, 10), to)).toBe('translate(-100px, 0px)')
  })
})

describe('the fade on the way', () => {
  it('is out in the first part of the time', () => {
    expect(fading(1, 0, 0.5)).toEqual([{ opacity: 1 }, { opacity: 0, offset: 0.5 }, { opacity: 0 }])
  })

  it('is in during the last part, which mirrors it', () => {
    expect(fading(0, 1, 0.25)).toEqual([{ opacity: 0 }, { opacity: 0, offset: 0.75 }, { opacity: 1 }])
  })

  it('starts from where a turned movement left it', () => {
    expect(fading(0.4, 1, 0.5)[0]).toEqual({ opacity: 0.4 })
  })
})
