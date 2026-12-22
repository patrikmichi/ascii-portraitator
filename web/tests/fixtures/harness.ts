import * as engine from '../../src/engine'
import { hooks, testEffects } from './effects'
import { portrait } from './portrait'

const registry = engine.createRegistry(testEffects)

/** A recipe of the tone style with the given changes. */
function recipe(changes: object = {}): engine.Recipe {
  return engine.parseRecipe({ version: 1, style: { id: 'tone' }, ...changes }, registry)
}

/** Number of bytes that differ, and the average difference per byte. */
function compare(a: engine.Bitmap, b: engine.Bitmap): { differing: number; average: number } {
  if (a.width !== b.width || a.height !== b.height) {
    throw new Error(`sizes differ: ${a.width}×${a.height} and ${b.width}×${b.height}`)
  }
  let differing = 0
  let total = 0
  for (let i = 0; i < a.data.length; i++) {
    const difference = Math.abs(a.data[i]! - b.data[i]!)
    if (difference) differing++
    total += difference
  }
  return { differing, average: total / a.data.length }
}

const harness = { engine, registry, recipe, compare, portrait, hooks }

declare global {
  interface Window {
    harness: typeof harness
  }
}

window.harness = harness
