import { describe, expect, it, vi } from 'vitest'
import { createTooltipGuard, isCut } from '../../src/lib/tooltipGuard'

describe('tooltips while the page scrolls', () => {
  it('closes the open ones', () => {
    const guard = createTooltipGuard()
    const [first, second] = [vi.fn(), vi.fn()]
    guard.opened(first)
    guard.opened(second)
    guard.closed(second)
    guard.scrolled()
    expect(first).toHaveBeenCalledOnce()
    expect(second).not.toHaveBeenCalled()
  })

  it('opens none for content that moved under a still pointer, until the pointer moves', () => {
    const guard = createTooltipGuard()
    guard.moved(10, 10)
    expect(guard.allows('trigger-hover')).toBe(true)
    guard.scrolled()
    expect(guard.allows('trigger-hover')).toBe(false)
    guard.moved(10, 10)
    expect(guard.allows('trigger-hover')).toBe(false)
    guard.moved(10, 11)
    expect(guard.allows('trigger-hover')).toBe(true)
  })

  it('still opens one for the keyboard after a scroll', () => {
    const guard = createTooltipGuard()
    guard.scrolled()
    expect(guard.allows('trigger-focus')).toBe(true)
  })
})

describe('a name that needs a tooltip', () => {
  const shown = (scrollHeight: number, clientHeight: number) => ({ scrollHeight, clientHeight })

  it('is one shortened by the page', () => {
    expect(isCut('A long…name', 'A long, long name', shown(16, 16))).toBe(true)
  })

  it('is one with lines past those shown', () => {
    expect(isCut('Braille on white', 'Braille on white', shown(48, 32))).toBe(true)
  })

  it('is not one printed whole', () => {
    expect(isCut('Braille on white', 'Braille on white', shown(32, 32))).toBe(false)
  })
})
