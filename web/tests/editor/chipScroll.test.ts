import { expect, it } from 'vitest'
import { fade, revealed } from '../../src/editor/chipScroll'

it('fades only the edges that hide more', () => {
  const row = { clientWidth: 100, scrollWidth: 300 }
  expect(fade({ scrollLeft: 0, clientWidth: 300, scrollWidth: 300 })).toBeUndefined()
  expect(fade({ ...row, scrollLeft: 0 })).toBe('linear-gradient(to right, black, black calc(100% - 24px), transparent)')
  expect(fade({ ...row, scrollLeft: 200 })).toBe('linear-gradient(to right, transparent, black 24px, black)')
  expect(fade({ ...row, scrollLeft: 100 })).toContain('transparent, black 24px, black calc')
})

it('scrolls no further than it takes to show a part clear of the fades', () => {
  expect(revealed(150, 40, 0, 200)).toBe(14)
  expect(revealed(50, 40, 100, 200)).toBe(26)
  expect(revealed(100, 40, 60, 200)).toBe(60)
})
