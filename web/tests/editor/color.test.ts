import { expect, it } from 'vitest'
import { hexOf, hsvOf, withRecent } from '../../src/editor/inspector/color'

it('takes a color to hue, saturation and brightness and back', () => {
  for (const hex of ['#000000', '#FFFFFF', '#FF0000', '#00FF00', '#0000FF', '#2C0842', '#31C5B5', '#808080', '#FF00FE']) {
    expect(hexOf(hsvOf(hex))).toBe(hex)
  }
  expect(hsvOf('#FF00FF')).toEqual({ h: 300, s: 1, v: 1 })
  expect(hexOf({ h: 360, s: 1, v: 1 })).toBe('#FF0000')
})

it('lists the last used colors, newest first and once each', () => {
  expect(withRecent(['#111111', '#222222'], '#222222')).toEqual(['#222222', '#111111'])
  expect(withRecent(['1', '2', '3', '4', '5', '6', '7', '8'], '9')).toEqual(['9', '1', '2', '3', '4', '5', '6', '7'])
})
