import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { parseRecipe } from '../../src/effects'
import { AdjustSection } from '../../src/editor/inspector/AdjustSection'

it('puts automatic exposure above face detail, whichever adjustment runs first', () => {
  const recipe = parseRecipe({ version: 1, style: { id: 'ascii' } })
  const nothing = () => {}
  const markup = renderToStaticMarkup(
    createElement(AdjustSection, { recipe, disabled: false, change: nothing, commit: nothing, faces: 1, cutout: true }),
  )
  const at = (label: string) => markup.indexOf(`>${label}<`)
  expect(at('Automatic exposure and contrast')).toBeGreaterThan(-1)
  expect(at('Automatic exposure and contrast')).toBeLessThan(at('Face detail'))
  expect(at('Noise reduction')).toBeGreaterThan(at('Face detail'))
})
