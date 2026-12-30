import { describe, expect, it } from 'vitest'
import { added, single, type Branches } from '../../../src/editor/flow/branches'
import { graphOf, offers, recipeOf, type Graph } from '../../../src/editor/flow/graph'
import { looksFor } from '../../../src/editor/catalog'
import { parseRecipe, registry } from '../../../src/effects'
import { loopSeconds } from '../../../src/engine/motion'
import { backdrops, blends, fonts, maxLayers, maxTexts, scopes, textFonts, type Param, type Recipe } from '../../../src/engine'

const source = { kind: 'look' as const, id: 'one' }
const branchesOf = (...recipes: Recipe[]): Branches =>
  recipes.slice(1).reduce((all, recipe) => added(all, { recipe, source }), single({ recipe: recipes[0]!, source }))

/** The same recipes for a seed every time. */
function generator(seed: number) {
  let state = seed
  const random = () => {
    state = (state + 0x6d2b79f5) | 0
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state)
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32
  }
  const whole = (most: number) => Math.floor(random() * (most + 1))
  const pick = <T>(all: readonly T[]): T => all[whole(all.length - 1)]!
  const flag = () => random() < 0.5
  const color = () => `#${whole(0xffffff).toString(16).padStart(6, '0').toUpperCase()}`
  const between = (min: number, max: number) => min + random() * (max - min)
  const value = (param: Param) => {
    if (param.type === 'number') return param.integer ? Math.round(between(param.min, param.max)) : between(param.min, param.max)
    if (param.type === 'choice') return pick(param.options).value
    if (param.type === 'boolean') return flag()
    if (param.type === 'color') return color()
    if (param.type === 'curve') return [[0, whole(255)], [128, whole(255)], [255, whole(255)]]
    return param.default
  }
  const values = (params: readonly Param[]) => Object.fromEntries(params.filter(flag).map((param) => [param.id, value(param)]))
  const layer = () => {
    const style = pick(registry.styles)
    return {
      ...(flag() && { name: `layer ${whole(9)}` }),
      style: { id: style.id, params: values(style.params) },
      font: pick(fonts).id,
      intensity: { brightness: between(-1, 1), contrast: between(-1, 1), coverage: random() },
      color: { mode: pick(['palette', 'photo', 'photo-palette']), background: color(), ink: color(), count: 2 + whole(14) },
      area: pick(scopes),
      opacity: random(),
      blend: pick(blends),
      hidden: flag(),
    }
  }
  const text = () => {
    const face = pick(textFonts)
    return {
      content: `text ${whole(99)}`,
      font: face.id,
      weight: Number(pick(Object.keys(face.files))),
      size: between(0.01, 1),
      x: random(),
      y: random(),
      rotation: between(-180, 180),
      color: color(),
      ...(flag() && { outline: { width: between(0.005, 0.2), color: color() } }),
      opacity: random(),
      blend: pick(blends),
      into: flag(),
      effects: flag(),
      ...(flag() && { hidden: true }),
    }
  }
  return () => {
    const { opacity, ...bottom } = layer()
    return parseRecipe({
      version: 1,
      adjust: values(registry.adjustments.flatMap((each) => each.params)),
      faceDetail: random(),
      ...bottom,
      styleOpacity: opacity,
      layers: Array.from({ length: whole(maxLayers) }, layer),
      texts: Array.from({ length: whole(maxTexts) }, text),
      post: registry.post
        .filter(() => random() < 0.2)
        .map((effect) => ({ id: effect.id, scope: effect.scoped === false ? 'all' : pick(scopes), params: values(effect.params) })),
      ...(flag() && { ground: color() }),
      backdrop: pick(backdrops),
      backdropSoftness: between(0.25, 4),
      backdropOpacity: random(),
      backdropColor: color(),
      backdropGradient: { from: color(), to: color(), angle: between(0, 360), shape: pick(['linear', 'radial']) },
      backdropPicture: { fit: pick(['cover', 'contain']), softness: random() },
      seed: whole(1000),
      ...(flag() && {
        motion: {
          seconds: loopSeconds.min + whole(loopSeconds.max - loopSeconds.min),
          effects: registry.motion.filter(flag).map((effect) => ({ id: effect.id, params: values(effect.params) })),
        },
      }),
    })
  }
}

/** Every node lies on a way from the photo to the output of its branch, and no way crosses branches. */
function expectDrawable({ nodes, edges }: Graph) {
  const byId = new Map(nodes.map((node) => [node.id, node]))
  expect(byId.size).toBe(nodes.length)
  for (const { source, target } of edges) {
    const [from, to] = [byId.get(source)!, byId.get(target)!]
    expect(to.column).toBeGreaterThan(from.column)
    if ('branch' in from) expect('branch' in to && to.branch).toBe(from.branch)
  }
  for (const node of nodes) {
    expect(edges.some(({ target }) => target === node.id)).toBe(node.type !== 'photo')
    expect(edges.some(({ source }) => source === node.id)).toBe(node.type !== 'output')
  }
}

const ready = [...looksFor(true), ...looksFor(false)].map((look) => look.recipe)

describe('the graph', () => {
  it('shows every ready look, and reads it back', () => {
    for (const recipe of ready) {
      const graph = graphOf(branchesOf(recipe))
      expectDrawable(graph)
      expect(recipeOf(graph, 1)).toEqual(recipe)
    }
  })

  it('shows generated recipes of up to four layers and texts in up to four branches, and reads them back', () => {
    const next = generator(1)
    const seen = { layers: new Set<number>(), texts: new Set<number>() }
    for (let i = 0; i < 300; i++) {
      const branches = branchesOf(...Array.from({ length: 1 + (i % 4) }, next))
      const graph = graphOf(branches)
      expectDrawable(graph)
      for (const { id, recipe } of branches.list) {
        expect(recipeOf(graph, id)).toEqual(recipe)
        seen.layers.add(recipe.layers?.length ?? 0)
        seen.texts.add(recipe.texts?.length ?? 0)
      }
    }
    expect([seen.layers.size, seen.texts.size]).toEqual([maxLayers + 1, maxTexts + 1])
  })

  const plain = parseRecipe({ version: 1, style: { id: 'ascii' } })

  it('is one chain for one style without effects, which holds its background', () => {
    const { nodes } = graphOf(branchesOf(plain))
    expect(nodes.map((node) => node.type)).toEqual(['photo', 'adjust', 'style', 'output'])
    expect(nodes[2]).toHaveProperty('background.backdrop', 'palette')
  })

  it('puts texts where their flags draw them, around the styles and effects', () => {
    const recipe = parseRecipe({
      version: 1,
      style: { id: 'ascii' },
      layers: [{ style: { id: 'dither' } }],
      post: [{ id: 'grain' }],
      texts: [
        { content: 'last' },
        { content: 'under effects', effects: true },
        { content: 'in the photo', into: true },
      ],
    })
    const { nodes, edges } = graphOf(branchesOf(recipe))
    const name = (id: string) => {
      const node = nodes.find((each) => each.id === id)!
      return node.type === 'text' ? node.text.content : node.type
    }
    expect(edges.map(({ source, target }) => `${name(source)} > ${name(target)}`)).toEqual([
      'photo > adjust',
      'adjust > in the photo',
      'in the photo > style',
      'in the photo > style',
      'style > combine',
      'style > combine',
      'combine > under effects',
      'under effects > effect',
      'effect > last',
      'last > output',
    ])
    expect(nodes.filter((node) => node.type === 'style' && node.background)).toEqual([])
  })

  it('shares the photo and its development, and is ordered from left to right and top down', () => {
    const { nodes } = graphOf(branchesOf(plain, parseRecipe({ version: 1, style: { id: 'dither' } })))
    expect(nodes.map((node) => node.id)).toEqual(['photo', 'adjust', '1:style:0', '2:style:0', '1:output', '2:output'])
  })

  it('refuses nodes the engine cannot draw', () => {
    const graph = graphOf(branchesOf(plain))
    const style = graph.nodes.find((node) => node.type === 'style')!
    const many = Array.from({ length: maxLayers + 1 }, (_, i) => ({ ...style, id: `more ${i}`, index: i + 1 }))
    expect(() => recipeOf({ ...graph, nodes: [...graph.nodes, ...many] }, 1)).toThrow('layers')
  })

  it('offers what a branch has room for', () => {
    expect(offers(plain)).toEqual({ style: true, text: true, effects: registry.post.map(({ id }) => id) })
    const full = parseRecipe({
      version: 1,
      style: { id: 'ascii' },
      layers: Array(maxLayers).fill({ style: { id: 'ascii' } }),
      texts: Array(maxTexts).fill({ content: 'a' }),
      post: [{ id: 'grain' }],
    })
    expect(offers(full)).toMatchObject({ style: false, text: false })
    expect(offers(full).effects).not.toContain('grain')
  })
})

it('shows a switched off effect in the engine\'s order, and leaves it out of the recipe', () => {
  const [bloom, grain] = parseRecipe({ version: 1, style: { id: 'ascii' }, post: [{ id: 'bloom' }, { id: 'grain' }] }).post
  const recipe = parseRecipe({ version: 1, style: { id: 'ascii' }, post: [grain] })
  const branches = single({ recipe, source, bypassed: [bloom!] })
  const graph = graphOf(branches)
  const effects = graph.nodes.flatMap((node) => (node.type === 'effect' ? [[node.step.id, node.off ?? false]] : []))
  const order = registry.post.map(({ id }) => id).filter((id) => id === 'bloom' || id === 'grain')
  expect(effects).toEqual(order.map((id) => [id, id === 'bloom']))
  expect(recipeOf(graph, 1).post).toEqual([grain])
})

it('keeps the motion of a recipe, which no node shows, through the graph and back', () => {
  const recipe = parseRecipe({ version: 1, style: { id: 'ascii' }, motion: { seconds: 5, effects: [{ id: 'shimmer' }] } })
  expect(recipe.motion?.effects).toHaveLength(1)
  expect(recipeOf(graphOf(single({ recipe, source })), 1)).toEqual(recipe)
})
