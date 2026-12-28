import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { parseRecipe } from '../../src/effects'
import { adjustParams } from '../../src/editor/catalog'
import { AdjustSection } from '../../src/editor/inspector/AdjustSection'

function rendered() {
  const recipe = parseRecipe({ version: 1, style: { id: 'ascii' } })
  const nothing = () => {}
  const markup = renderToStaticMarkup(
    createElement(AdjustSection, { recipe, disabled: false, change: nothing, commit: nothing, faces: 1, cutout: true }),
  )
  return (label: string) => markup.indexOf(`>${label}<`)
}

it('puts automatic exposure above face detail, whichever adjustment runs first', () => {
  const at = rendered()
  expect(at('Automatic exposure and contrast')).toBeGreaterThan(-1)
  expect(at('Automatic exposure and contrast')).toBeLessThan(at('Face detail'))
  expect(at('Noise reduction')).toBeGreaterThan(at('Face detail'))
})

it('lays every adjustment out as a photo editor does: light, then presence, then detail', () => {
  const at = rendered()
  const labels = [
    'Light', 'Exposure', 'Contrast', 'Highlights', 'Shadows', 'Brightness', 'Gamma',
    'Presence', 'Clarity', 'Saturation',
    'Detail', 'Sharpen', 'Noise reduction', 'Blur',
  ]
  const places = labels.map(at)
  expect(places).toEqual([...places].sort((one, other) => one - other))
  expect(places[0]).toBeGreaterThan(at('Face detail'))
  // None is left out.
  expect(adjustParams.map(({ label }) => label).filter((label) => label !== 'Automatic exposure and contrast').sort()).toEqual(
    labels.filter((label) => !['Light', 'Presence', 'Detail'].includes(label)).sort(),
  )
})
