/** What the effects with a place draw, compared in the browser. */
import type { Photo } from '../../../src/engine'
import type {} from '../harness'
import { before } from './before'

/** A renderer of the shipped effects as they were before they had a place. */
function renderers() {
  const { effects, engine } = window.studio
  const then = effects.effects.map((effect) => before.find(({ id }) => id === effect.id) ?? effect)
  return { now: engine.createRenderer(effects.registry), then: engine.createRenderer(engine.createRegistry(then)) }
}

/** Each effect as made, and with each of its older settings changed. */
const older: Record<string, readonly Record<string, unknown>[]> = {
  bloom: [{}, { strength: 1, radius: 0.05, threshold: 0.2 }, { strength: 0.3, radius: 0.004, threshold: 0.9 }],
  vignette: [{}, { amount: 1, clear: 0, color: '#3040A0' }, { amount: 0.3, clear: 0.9 }],
  'zoom-blur': [{}, { amount: 0.12, clear: 0 }, { amount: 0.03, clear: 0.5 }],
  'lens-distortion': [{}, { amount: -0.6 }, { amount: 1 }],
  kaleidoscope: [{}, { amount: 0.5, segments: 7, angle: 100, zoom: 0.6 }],
  'light-leak': [{}, { amount: 1, color: '#2FD0FF' }],
}

/** The photo as it came, and turned with a part of it taken. */
const photos = (): Photo[] => {
  const photo = window.studio.portrait()
  return [photo, { ...photo, turn: { rotate: 90, straighten: 7 }, crop: { x: 90, y: 40, width: 420, height: 500 } }]
}

/** How many pixels differ from what was drawn before, and by how much at most, of every effect with these settings and every look that uses one. */
export async function againstBefore(id: string) {
  const { engine, looks, recipe, compare } = window.studio
  const { now, then } = renderers()
  const differences: Record<string, { differing: number; max: number }> = {}
  for (const [at, params] of older[id]!.entries()) {
    for (const [turned, photo] of photos().entries()) {
      for (const backdrop of ['palette', 'transparent']) {
        const look = recipe('full-block', { color: { mode: 'photo' }, backdrop, post: [{ id, params }] })
        const options = { size: 700, tileSize: turned ? 256 : undefined }
        const was = (await then.render(photo, look, options)).image
        differences[`${at} ${turned} ${backdrop}`] = compare(was, (await now.render(photo, look, options)).image)
      }
      // The same effect over layers, and on the node that merges two looks.
      const post = [{ id, params }]
      const layers = [{ style: { id: 'ascii' }, area: 'all', opacity: 0.6, blend: 'screen' }]
      for (const [name, picture] of Object.entries({ layers: recipe('full-block', { color: { mode: 'photo' }, post, layers }), merge: merged([], post) })) {
        const options = { size: 500, tileSize: turned ? 256 : undefined }
        const was = (await then.render(photo, picture, options)).image
        differences[`${at} ${turned} ${name}`] = compare(was, (await now.render(photo, picture, options)).image)
      }
    }
  }
  const used = [...looks.looks, ...looks.motions].filter(({ recipe }) =>
    engine.looksIn(recipe).some((each) => each.post.some((step) => step.id === id)),
  )
  const [photo] = photos()
  for (const look of used) {
    const options = { size: 500, ...(look.recipe.version === 1 && look.recipe.motion && { phase: 0.3 }) }
    const was = (await then.render(photo!, look.recipe, options)).image
    differences[look.id] = compare(was, (await now.render(photo!, look.recipe, options)).image)
  }
  return differences
}

/** A value of each setting an effect with a place was given. */
export const newer: Record<string, Record<string, unknown>> = {
  bloom: { center: [0.2, 0.3], area: 0.25, softness: 0.05, spread: 1, tint: '#FF2A00', tintAmount: 1 },
  vignette: { center: [0.2, 0.3], scale: 0.5, softness: 0.05, roundness: 1 },
  'zoom-blur': { center: [0.1, 0.9] },
  'lens-distortion': { center: [0.1, 0.9] },
  kaleidoscope: { center: [0.3, 0.3] },
  'light-leak': { center: [0.8, 0.2] },
}

/** The settings each new one is seen with: Softness shows where an area ends, and Bloom at full. */
const seenWith: Record<string, Record<string, unknown>> = {
  bloom: { strength: 1, radius: 0.05, threshold: 0.2, area: 0.3 },
}

/** For each new setting, how many pixels it changes, and how many differ between tiles and one piece. */
export async function newSettings(id: string) {
  const { effects, engine, portrait, recipe, compare } = window.studio
  const renderer = engine.createRenderer(effects.registry)
  const photo = portrait()
  const draw = async (params: object, tileSize?: number) => {
    const look = recipe('full-block', { color: { mode: 'photo' }, post: [{ id, params }] })
    return (await renderer.render(photo, look, { size: 900, tileSize })).image
  }
  const base = seenWith[id] ?? {}
  const plain = await draw(base)
  const results: { setting: string; changed: number; tiled: number }[] = []
  // A place moved, and the settings that say how it reaches, against the same without them.
  for (const [setting, value] of Object.entries(newer[id]!)) {
    const params = { ...base, ...(setting === 'tintAmount' && { tint: '#FF2A00' }), ...(setting === 'tint' && { tintAmount: 1 }), [setting]: value }
    const without = setting === 'tint' ? await draw({ ...base, tintAmount: 1 }) : plain
    const image = await draw(params)
    results.push({ setting, changed: compare(without, image).differing, tiled: compare(image, await draw(params, 256)).differing })
  }
  return results
}

/** A merged picture of two looks, each with effects of its own, and effects on the node that merges them. */
function merged(post: object[], after: object[] = []) {
  const { effects, recipe } = window.studio
  const side = (id: string, ink: string) => {
    const { version: _, adjust: __, faceDetail: ___, ...look } = recipe('ascii', { post, color: { ink } })
    return { id, type: 'look', ...look }
  }
  return effects.parsePicture({
    version: 2,
    adjust: { auto: false },
    nodes: [side('a', '#FF8800'), side('b', '#0088FF'), { id: 'c', type: 'merge', inputs: ['a', 'b'], blend: 'screen', post: after }],
  })
}

/**
 * Every effect with its place moved, as one look, with layers, merged and moving: how many pixels
 * differ between tiles and one piece, and how far the cells of the preview are from those of the export.
 */
export async function moved(id: string) {
  const { effects, engine, portrait, recipe, cellColors, compare } = window.studio
  const renderer = engine.createRenderer(effects.registry)
  const [, turned] = photos()
  const post = [{ id, params: newer[id]! }]
  const layers = [{ style: { id: 'ascii' }, area: 'all', opacity: 0.6, blend: 'screen' }]
  const pictures = {
    look: recipe('full-block', { color: { mode: 'photo' }, post }),
    layers: recipe('full-block', { color: { mode: 'photo' }, post, layers }),
    merge: merged(post, post),
    motion: recipe('full-block', { color: { mode: 'photo' }, post, motion: { seconds: 2, effects: [{ id: 'shimmer' }] } }),
  }
  const results: Record<string, { tiled: number; mean: number }> = {}
  for (const [name, picture] of Object.entries(pictures)) {
    for (const photo of [portrait(), turned!]) {
      const phase = name === 'motion' ? 0.4 : undefined
      const at = async (size: number, tileSize?: number) => (await renderer.render(photo, picture, { size, tileSize, phase })).image
      const exported = await at(1600)
      const cells = (image: Parameters<typeof cellColors>[0]) => cellColors(image, 60, 75)
      results[`${name}${photo === turned ? ' turned' : ''}`] = {
        tiled: compare(exported, await at(1600, 256)).differing,
        mean: compare(cells(exported), cells(await at(800))).mean,
      }
    }
  }
  return results
}

/** The corner of the picture that an effect moved there works on, and the one across from it. */
export async function placed() {
  const { effects, engine, portrait, recipe } = window.studio
  const renderer = engine.createRenderer(effects.registry)
  const photo = portrait()
  const draw = async (post: object[]) =>
    (await renderer.render(photo, recipe('full-block', { color: { mode: 'photo' }, post }), { size: 750 })).image
  const plain = await draw([])
  /** How much the brightness changed in the square of this side at a place. */
  const changedAt = (image: ImageData, x: number, y: number) => {
    let sum = 0
    for (let down = 0; down < 60; down++) {
      for (let across = 0; across < 60; across++) {
        const i = ((Math.round(y * (image.height - 60)) + down) * image.width + Math.round(x * (image.width - 60)) + across) * 4
        for (let c = 0; c < 3; c++) sum += Math.abs(image.data[i + c]! - plain.data[i + c]!)
      }
    }
    return sum / 3600
  }
  const bloom = await draw([{ id: 'bloom', params: { strength: 1, threshold: 0, radius: 0.05, center: [0, 0], area: 0.2, softness: 0 } }])
  const vignette = await draw([{ id: 'vignette', params: { amount: 1, center: [0, 0] } }])
  return {
    bloom: [changedAt(bloom, 0, 0), changedAt(bloom, 1, 1)],
    vignette: [changedAt(vignette, 0, 0), changedAt(vignette, 1, 1)],
  }
}
