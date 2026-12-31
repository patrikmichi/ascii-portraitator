/**
 * What the nodes read, kept outside React's context so that a node renders again only when
 * something that it shows has changed, not at every step of a drag in another branch.
 */
import type { Flow } from './context'

export interface FlowStore {
  get(): Flow
  set(flow: Flow): void
  subscribe(changed: () => void): () => void
}

/** A store whose functions stay the same and call those of the latest `set`. */
export function createFlowStore(first: Flow): FlowStore {
  let latest = first
  const forward =
    <A extends unknown[], R>(pick: (flow: Flow) => (...args: A) => R) =>
    (...args: A) =>
      pick(latest)(...args)
  const actions = {
    onFrame: forward((flow) => flow.onFrame),
    onOpen: forward((flow) => flow.onOpen),
    ownOf: forward((flow) => flow.ownOf),
    change: forward((flow) => flow.change),
    commit: forward((flow) => flow.commit),
    select: forward((flow) => flow.select),
    step: forward((flow) => flow.step),
    addEffect: forward((flow) => flow.addEffect),
    replaceEffect: forward((flow) => flow.replaceEffect),
    addBranch: forward((flow) => flow.addBranch),
    addLayer: forward((flow) => flow.addLayer),
    addText: forward((flow) => flow.addText),
    join: forward((flow) => flow.join),
    merge: forward((flow) => flow.merge),
    addMergeEffect: forward((flow) => flow.addMergeEffect),
    show: forward((flow) => flow.show),
    exportNode: forward((flow) => flow.exportNode),
    remove: forward((flow) => flow.remove),
    attach: forward((flow) => flow.attach),
    retry: forward((flow) => flow.retry),
    onStarted: forward((flow) => flow.onStarted),
    chooseMotion: forward((flow) => flow.chooseMotion),
  }
  const onExport = forward((flow) => flow.onExport!)
  const setCutout = forward((flow) => flow.cutout.set)
  const choose = forward((flow) => flow.picture.onChoose)
  const takeAway = forward((flow) => flow.picture.onRemove)
  const lasting = (flow: Flow): Flow => ({
    ...flow,
    ...actions,
    onExport: flow.onExport && onExport,
    cutout: { ...flow.cutout, set: setCutout },
    picture: { ...flow.picture, onChoose: choose, onRemove: takeAway },
  })
  let live = lasting(first)
  const listeners = new Set<() => void>()
  return {
    get: () => live,
    set(flow) {
      latest = flow
      live = lasting(flow)
      for (const changed of listeners) changed()
    },
    subscribe(changed) {
      listeners.add(changed)
      return () => listeners.delete(changed)
    },
  }
}

/** All that the node with this id shows, to tell whether it has to be rendered again. */
export function shownBy(flow: Flow, id: string): readonly unknown[] {
  const node = flow.graph.nodes.find((each) => each.id === id)
  if (!node) return []
  const { disabled, cutout, photo, small } = flow
  const always = [node.type, disabled, cutout.on, cutout.transparent, cutout.has, cutout.masked]
  if ('merge' in node) {
    const inputs = node.type === 'merge' ? node.settings.inputs : []
    return [...always, flow.branches, flow.noted === node.id, small, photo?.image, photo?.crop, photo?.turn, flow.onExport !== undefined, ...[node.merge, ...inputs].map((id) => flow.previews.get(id))]
  }
  switch (node.type) {
    case 'photo':
      return [...always, flow.name, photo?.image, photo?.turn, small, flow.frame, flow.turn]
    case 'adjust':
      return [...always, JSON.stringify(node.adjust), node.faceDetail, flow.faces]
    case 'output':
      return [...always, ...place(flow, node.branch), flow.branches.list.find((each) => each.id === node.branch), flow.previews.get(node.branch), photo?.image, photo?.crop, photo?.turn, flow.onExport !== undefined]
    default: {
      const { list, selected } = flow.branches
      const own = list.find((each) => each.id === node.branch)
      return [
        ...always,
        ...place(flow, node.branch),
        own,
        list.length,
        selected === node.branch,
        flow.noted === node.id,
        small,
        flow.picture.chosen,
        flow.tones.subject,
        flow.tones.picture,
        flow.tones.bands,
        flow.previews.get(node.branch)?.problem,
      ]
    }
  }
}

const place = (flow: Flow, branch: number) => [flow.branches.list.findIndex((each) => each.id === branch)]
