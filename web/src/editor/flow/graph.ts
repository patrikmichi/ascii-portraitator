/**
 * The branches as a graph. It is made from the recipes and can be read back into them, so it
 * shows all a recipe holds and nothing the engine cannot draw.
 */
import { parseRecipe, registry } from '../../effects'
import { layersOf, maxLayers, maxTexts, type Layer, type MergeMask, type PostStep, type Recipe, type Text } from '../../engine'
import { ordered } from '../inspector/steps'
import type { Branches, Merge } from './branches'
import { leavesOf, treeOf, outputs } from './merges'

/** What lies under the layers of a branch. */
export type Background = Pick<
  Recipe,
  'backdrop' | 'backdropSoftness' | 'backdropOpacity' | 'backdropColor' | 'backdropGradient' | 'backdropPicture' | 'ground'
>

export type NodeContent =
  | { type: 'photo' }
  | { type: 'adjust'; adjust: Recipe['adjust']; faceDetail: number }
  /** `background` where the branch has no combine node to hold it. */
  | { type: 'style'; branch: number; index: number; layer: Layer; background?: Background }
  /** The layers and texts of a branch brought together. */
  | { type: 'combine'; branch: number; background: Background }
  /** `index` is the text's place in the recipe, which its place in the graph does not tell. */
  | { type: 'text'; branch: number; index: number; text: Text }
  /** `off` where the effect is switched off, which the recipe then does not hold. */
  | { type: 'effect'; branch: number; step: PostStep; off?: true }
  /** `rest` holds what of the recipe no node shows, so that it is read back with it. */
  | { type: 'output'; branch: number; seed: number; rest: object }
  /** The nodes of a merge, placed in the rows of the branch `lane`. */
  | { type: 'merge'; merge: number; lane: number; settings: Merge }
  | { type: 'mask'; merge: number; lane: number; mask: MergeMask }
  | { type: 'merge-effect'; merge: number; lane: number; step: PostStep; off?: true }
  | { type: 'result'; merge: number; lane: number }

export type FlowNode = NodeContent & {
  id: string
  /** How many steps the node is from the photo, which places it from left to right. */
  column: number
}

export interface Edge {
  id: string
  source: string
  target: string
  /** Which input of a merge it goes into. */
  targetHandle?: 'first' | 'second' | 'mask'
}

export interface Graph {
  /** From left to right, and from the top branch down, which is the order they are reached in. */
  nodes: readonly FlowNode[]
  edges: readonly Edge[]
}

function backgroundOf(recipe: Recipe): Background {
  const { backdrop, backdropSoftness, backdropOpacity, backdropColor, backdropGradient, backdropPicture, ground } = recipe
  return {
    backdrop,
    backdropSoftness,
    backdropOpacity,
    backdropColor,
    backdropGradient,
    backdropPicture,
    ...(ground !== undefined && { ground }),
  }
}

/** The fields of a recipe that no node shows, whatever they are. */
function restOf(recipe: Recipe): object {
  const { version, adjust, faceDetail, font, style, intensity, color, ground, backdrop, backdropSoftness, backdropOpacity, backdropColor,
    backdropGradient, backdropPicture, styleOpacity, blend, post, seed, layers, area, hidden, name, texts, ...rest } = recipe
  return rest
}

export function graphOf(branches: Branches): Graph {
  const { list } = branches
  const nodes = new Map<string, FlowNode>()
  const edges: Edge[] = []
  const place = (id: string, content: NodeContent, from: readonly string[]) => {
    const column = from.length ? Math.max(...from.map((each) => nodes.get(each)!.column)) + 1 : 0
    nodes.set(id, { ...content, id, column })
    for (const source of from) edges.push({ id: `${source}>${id}`, source, target: id })
    return id
  }
  const { adjust, faceDetail } = list[0]!.recipe
  const photo = place('photo', { type: 'photo' }, [])
  const developed = place('adjust', { type: 'adjust', adjust, faceDetail }, [photo])

  for (const { id: branch, recipe, bypassed = [] } of list) {
    const texts = (recipe.texts ?? []).map((text, index) => ({ text, index }))
    /** The texts of one kind, one after another from `from`. */
    const chain = (from: string, wanted: (text: Text) => boolean) =>
      texts
        .filter(({ text }) => wanted(text))
        .reduce((last, { text, index }) => place(`${branch}:text:${index}`, { type: 'text', branch, index, text }, [last]), from)

    // A text in the photo is drawn by the styles, so it comes before them.
    const photographed = chain(developed, (text) => text.into)
    const layers = layersOf(recipe, {}).map(({ layer }) => layer)
    const combined = layers.length > 1 || texts.length > 0
    const styles = layers.map((layer, index) =>
      place(
        `${branch}:style:${index}`,
        { type: 'style', branch, index, layer, ...(!combined && { background: backgroundOf(recipe) }) },
        [photographed],
      ),
    )
    let last = combined
      ? place(`${branch}:combine`, { type: 'combine', branch, background: backgroundOf(recipe) }, styles)
      : styles[0]!
    last = chain(last, (text) => !text.into && text.effects)
    for (const step of ordered([...recipe.post, ...bypassed])) {
      const off = bypassed.includes(step) ? ({ off: true } as const) : undefined
      last = place(`${branch}:effect:${step.id}`, { type: 'effect', branch, step, ...off }, [last])
    }
    last = chain(last, (text) => !text.into && !text.effects)
    place(`${branch}:output`, { type: 'output', branch, seed: recipe.seed, rest: restOf(recipe) }, [last])
  }

  /** The node that holds the finished picture of a branch or a merge. */
  const finished = (id: number) => `${id}:output`
  // A merge comes after the merges it takes in.
  const sorted = new Set(outputs(branches).flatMap((id) => treeOf(branches, id)))
  for (const id of sorted) {
    const settings = branches.merges?.find((merge) => merge.id === id)
    if (!settings) continue
    const lane = leavesOf(branches, id)[0]!
    const node = `${id}:merge`
    const [first, second] = settings.inputs.map(finished) as [string, string]
    const column = Math.max(nodes.get(first)!.column, nodes.get(second)!.column) + 1
    nodes.set(node, { type: 'merge', merge: id, lane, settings, id: node, column })
    edges.push({ id: `${first}>${node}:first`, source: first, target: node, targetHandle: 'first' })
    edges.push({ id: `${second}>${node}:second`, source: second, target: node, targetHandle: 'second' })
    if (settings.mask) {
      const mask = `${id}:mask`
      nodes.set(mask, { type: 'mask', merge: id, lane, mask: settings.mask, id: mask, column: column - 1 })
      edges.push({ id: `${mask}>${node}`, source: mask, target: node, targetHandle: 'mask' })
    }
    let last = node
    const bypassed = settings.bypassed ?? []
    for (const step of ordered([...settings.post, ...bypassed])) {
      const off = bypassed.includes(step) ? ({ off: true } as const) : undefined
      last = place(`${id}:effect:${step.id}`, { type: 'merge-effect', merge: id, lane, step, ...off }, [last])
    }
    place(finished(id), { type: 'result', merge: id, lane }, [last])
  }

  const order = new Map(list.map(({ id }, i) => [id, i]))
  const row = (node: FlowNode) => order.get(laneOf(node)!) ?? 0
  return { nodes: [...nodes.values()].sort((a, b) => a.column - b.column || row(a) - row(b)), edges }
}

/** The branch in whose rows a node stands; none for what all branches share. */
export const laneOf = (node: FlowNode): number | undefined => ('branch' in node ? node.branch : 'lane' in node ? node.lane : undefined)

/** The recipe that the nodes of a branch stand for. Throws where the engine would not accept it. */
export function recipeOf({ nodes }: Graph, branch: number): Recipe {
  const own = nodes.filter((node) => 'branch' in node && node.branch === branch)
  const all = <T extends NodeContent['type']>(type: T) => own.filter((node): node is FlowNode & { type: T } => node.type === type)
  const developed = nodes.find((node) => node.type === 'adjust')!
  const styles = all('style').sort((a, b) => a.index - b.index)
  const [bottom, ...layers] = styles.map(({ layer }) => layer)
  const { opacity, blend, ...first } = bottom!
  const output = all('output')[0]!
  return parseRecipe({
    ...output.rest,
    version: 1,
    adjust: developed.adjust,
    faceDetail: developed.faceDetail,
    ...first,
    styleOpacity: opacity,
    blend,
    ...(all('combine')[0] ?? styles[0]!).background,
    layers,
    texts: all('text')
      .sort((a, b) => a.index - b.index)
      .map(({ text }) => text),
    post: all('effect')
      .filter(({ off }) => !off)
      .map(({ step }) => step),
    seed: output.seed,
  })
}

/** What may still be added to a branch: another style, another text, and the effects it lacks. */
export function offers(recipe: Recipe) {
  const used = new Set(recipe.post.map(({ id }) => id))
  return {
    style: (recipe.layers?.length ?? 0) < maxLayers,
    text: (recipe.texts?.length ?? 0) < maxTexts,
    effects: registry.post.map(({ id }) => id).filter((id) => !used.has(id)),
  }
}
