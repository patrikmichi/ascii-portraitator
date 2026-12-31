import {
  Background,
  BackgroundVariant,
  getViewportForBounds,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type NodeChangeset,
  type Node,
  type NodeProps,
  type OnConnectEnd,
} from '@xyflow/react'
import { DownloadIcon, LayoutGridIcon, MaximizeIcon, PlusIcon, WandSparklesIcon } from 'lucide-react'
import { memo, useCallback, useContext, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type DragEvent, type FocusEvent, type KeyboardEvent, type ReactNode, type Ref } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { parseRecipe, registry } from '../../effects'
import type { Recipe } from '../../engine'
import { ActionBar } from '../ActionBar'
import { styleById } from '../catalog'
import type { Doc, Source } from '../history'
import { motions } from '../../looks'
import { reducedMotion } from '../motion/clock'
import { PlayBar } from '../motion/PlayBar'
import { motionless, moves, secondsOf } from '../motion/recipe'
import { ordered, withoutStep, withStep } from '../inspector/steps'
import { added as addedLayer, nextLayer, stackOf, withLook } from '../layers/stack'
import { addedText, newText } from '../text/texts'
import { maxZoom, minZoom } from '../view'
import { added, branchName, changed, mostBranches, removed, select, selectedBranch, unmerged, type Branches } from './branches'
import { MaskNode, MergeEffectNode, MergeNode, ResultNode } from './mergeNodes'
import { mergeById, mergeEffect, mergeName, merged, nodeIds, pictureOf, rewired, setMerge, shownOutput } from './merges'
import { CombineNode } from './CombineNode'
import { FlowContext, FlowStoreContext, type Flow } from './context'
import { effectType, lookType } from './drag'
import './flow.css'
import { graphOf, type FlowNode, type Graph } from './graph'
import { layout } from './layout'
import { AddItems, EffectItems, MergeEffectItems, MergeWithItems, StyleItems } from './menus'
import { AdjustNode, EffectNode, OutputNode, PhotoNode } from './nodes'
import type { Positions } from './positions'
import { finishedBy, joined, joining, removal, wiring } from './rules'
import { createFlowStore, shownBy } from './store'
import { StyleNode } from './StyleNode'
import { TextNode } from './TextNode'
import { usePreviews } from './usePreviews'

export interface FlowControl {
  /** Without a level the graph is fitted to the room. */
  zoom(level: number | undefined): void
}

type Given = Pick<
  Flow,
  'branches' | 'disabled' | 'name' | 'small' | 'photo' | 'cutout' | 'faces' | 'tones' | 'picture' | 'frame' | 'turn' | 'onFrame' | 'onOpen' | 'onExport' | 'ownOf' | 'commit' | 'select' | 'show' | 'exportNode' | 'step' | 'clock' | 'onStarted'
>

interface Props extends Given {
  theme: 'light' | 'dark'
  control: Ref<FlowControl>
  onZoom(zoom: number): void
  positions: Positions
  onPositions(update: (positions: Positions) => Positions): void
  /** A change to the selected branch. */
  onChange(update: (recipe: Recipe) => Recipe, transient?: boolean): void
  onBranches(update: (branches: Branches) => Branches, transient?: boolean): void
  /** Puts a look on the selected branch. */
  onApply(doc: Pick<Doc, 'recipe' | 'source'>): void
  /** The look that was dragged, unless it is gone. */
  lookOf(source: Pick<Source, 'kind' | 'id'>): Pick<Doc, 'recipe' | 'source'> | undefined
  /** What is said about the cutout. */
  status: ReactNode
  /** Where the looks are not beside the graph, the button that shows them. */
  looks: { open: boolean; onToggle(): void } | undefined
}

type CanvasNode = Node

/**
 * A node of one kind, as it stands in the graph now. The library draws its nodes a moment after
 * the graph has changed, when one of them may be gone.
 */
function current<T extends FlowNode['type']>(Component: (props: { node: FlowNode & { type: T } }) => ReactNode) {
  const Shown = memo(Component)
  return function Current({ id }: NodeProps) {
    const store = useContext(FlowStoreContext)!
    const [snapshot] = useState(() => {
      let kept: { shows: readonly unknown[]; flow: Flow } | undefined
      return () => {
        const flow = store.get()
        const shows = shownBy(flow, id)
        const same = kept?.shows.length === shows.length && shows.every((each, i) => each === kept!.shows[i])
        if (!same) kept = { shows, flow }
        return kept!.flow
      }
    })
    const flow = useSyncExternalStore(store.subscribe, snapshot)
    const node = flow.graph.nodes.find((each) => each.id === id)
    return node ? (
      <FlowContext value={flow}>
        <Shown node={node as FlowNode & { type: T }} />
      </FlowContext>
    ) : null
  }
}

const nodeTypes = {
  'flow-photo': current(PhotoNode),
  'flow-adjust': current(AdjustNode),
  'flow-style': current(StyleNode),
  'flow-combine': current(CombineNode),
  'flow-text': current(TextNode),
  'flow-effect': current(EffectNode),
  'flow-output': current(OutputNode),
  'flow-merge': current(MergeNode),
  'flow-mask': current(MaskNode),
  'flow-merge-effect': current(MergeEffectNode),
  'flow-result': current(ResultNode),
}

/** Room around a fitted graph, the dock's at the bottom included, and the time track's while there is one. */
const paddingWith = (bottom: number) => ({ top: '24px', right: '24px', bottom: `${bottom}px`, left: '24px' }) as const
const padding = paddingWith(96)
const trackedPadding = paddingWith(152)

/** The number that tells a node from others of its branch that are called the same, if there are any. */
function numberOf(node: FlowNode, { nodes }: Graph): number | undefined {
  if (node.type !== 'style' && node.type !== 'text') return
  const alike = nodes.filter(
    (each) =>
      each.type === node.type && each.branch === node.branch && (each.type !== 'style' || each.layer.style.id === (node as typeof each).layer.style.id),
  )
  if (alike.length > 1) return alike.map(({ id }) => id).toSorted().indexOf(node.id) + 1
}

/** What a node is called, which tells it from every other. */
function nameOf(node: FlowNode, branches: Branches, graph: Graph): string {
  const number = numberOf(node, graph)
  const nth = number ? ` ${number}` : ''
  const branch = 'branch' in node ? `, ${branchName(branches.list.findIndex(({ id }) => id === node.branch)).toLowerCase()}` : ''
  if ('merge' in node) {
    const merge = mergeName(branches.merges!.findIndex(({ id }) => id === node.merge)).toLowerCase()
    if (node.type === 'merge') return mergeName(branches.merges!.findIndex(({ id }) => id === node.merge))
    const kind = node.type === 'mask' ? 'Mask' : node.type === 'result' ? 'Output' : `Effect ${registry.post.find(({ id }) => id === node.step.id)!.label}`
    return `${kind}, ${merge}`
  }
  switch (node.type) {
    case 'style':
      return `Style ${styleById(node.layer.style.id).label}${nth}${branch}`
    case 'effect':
      return `Effect ${registry.post.find(({ id }) => id === node.step.id)!.label}${branch}`
    default:
      return `${node.type[0]!.toUpperCase()}${node.type.slice(1)}${nth}${branch}`
  }
}

const sourceOf = (name: string, recipe: Recipe): Source => ({ kind: 'opened', id: '', opened: { name, recipe } })

/** The menu asked for by letting a connector go over an empty place. */
interface Offer {
  from: string
  x: number
  y: number
}

function Canvas(props: Props) {
  const { branches, positions, onPositions, onChange, onBranches, onApply, lookOf, control, onZoom, select: selectBranch, show: showPicture, step } = props
  const reactFlow = useReactFlow()
  const graph = useMemo(() => graphOf(branches), [branches])
  const [chosen, setChosen] = useState<string>()
  const [sizes, setSizes] = useState<Readonly<Record<string, { width: number; height: number }>>>({})
  const [noted, setNoted] = useState<string>()
  /** Where the nodes being dragged are, which the editor hears of when they are let go. */
  const [dragged, setDragged] = useState<Positions>({})
  const [offer, setOffer] = useState<Offer>()
  /** The node to focus once it is there. */
  const [wanted, setWanted] = useState<string>()
  const pictures = nodeIds(branches).map((id) => ({ id, recipe: pictureOf(branches, id) }))
  const { previews, attach, retry } = usePreviews(props.photo, pictures, branches.selected, props.clock)

  const playable = pictures.some(({ recipe }) => moves(recipe))
  const room = useRef<HTMLDivElement>(null)
  /** Worked out here: the library's own fit waits for the nodes to be set again. */
  const fit = useCallback(() => {
    const { width, height } = room.current!.getBoundingClientRect()
    const bounds = reactFlow.getNodesBounds(reactFlow.getNodes())
    void reactFlow.setViewport(getViewportForBounds(bounds, width, height, minZoom, 1, playable ? trackedPadding : padding))
  }, [reactFlow, playable])

  useImperativeHandle(control, () => ({ zoom: (level) => (level === undefined ? fit() : void reactFlow.zoomTo(level)) }), [reactFlow, fit])

  // The whole graph is in sight once every node has its size.
  const fitted = useRef(false)
  useEffect(() => {
    if (fitted.current || !graph.nodes.every(({ id }) => sizes[id])) return
    fitted.current = true
    fit()
  }, [graph, sizes, fit])

  useEffect(() => {
    if (!wanted || !sizes[wanted]) return
    // In the frame after, once the library has drawn it and a list that closed has given up the focus.
    const frame = requestAnimationFrame(() => {
      const element = document.querySelector<HTMLElement>(`.react-flow__node[data-id="${CSS.escape(wanted)}"]`)
      if (!element) return
      element.focus()
      setWanted(undefined)
    })
    return () => cancelAnimationFrame(frame)
  }, [wanted, sizes, graph])

  const auto = layout(graph, branches.list.map(({ id }) => id))
  const nodes: CanvasNode[] = graph.nodes.map((node) => ({
    id: node.id,
    // The library styles some bare names as nodes of its own.
    type: `flow-${node.type}`,
    data: {},
    position: dragged[node.id] ?? positions[node.id] ?? auto[node.id]!,
    selected: node.id === chosen,
    ariaLabel: nameOf(node, branches, graph),
    ...(sizes[node.id] && { measured: sizes[node.id]! }),
  }))
  const edges = graph.edges.map((edge) => ({ ...edge, focusable: false, selectable: false }))

  const nodeAt = (id: string) => graph.nodes.find((each) => each.id === id)
  const branchOf = (id: string) => {
    const node = nodeAt(id)
    return node && 'branch' in node ? node : undefined
  }
  const mergeOf = (id: string) => {
    const node = nodeAt(id)
    return node && 'merge' in node ? node : undefined
  }

  const onNodesChange = (changes: NodeChangeset<CanvasNode>) => {
    for (const change of changes) {
      if (change.type === 'dimensions' && change.dimensions) {
        const { id, dimensions } = change
        setSizes((now) => (now[id]?.width === dimensions.width && now[id]?.height === dimensions.height ? now : { ...now, [id]: dimensions }))
      }
      if (change.type === 'position' && change.position) {
        const { id, position, dragging } = change
        if (dragging) setDragged((now) => ({ ...now, [id]: position }))
        else {
          // A step by the keyboard, or the end of a drag.
          setDragged(({ [id]: _, ...rest }) => rest)
          onPositions((now) => ({ ...now, [id]: position }))
        }
      }
      if (change.type === 'select') {
        setChosen((now) => (change.selected ? change.id : now === change.id ? undefined : now))
        const node = branchOf(change.id)
        if (change.selected && node) selectBranch(node.branch, node.type === 'style' ? node.index : undefined)
        const merge = mergeOf(change.id)
        if (change.selected && merge) showPicture(merge.merge)
      }
    }
  }

  /** The selected branch with a change, as the graph it makes. */
  const graphWith = (branch: number, update: (recipe: Recipe) => Recipe): Graph => {
    const at = select(branches, branch)
    const own = selectedBranch(at)
    return graphOf(changed(at, { ...own, recipe: update(own.recipe) }))
  }

  const predecessor = (of: Graph, id: string) => of.edges.find(({ target }) => target === id)?.source

  const change: Flow['change'] = (branch, update, transient) => {
    if (branch !== undefined) selectBranch(branch)
    onChange(update, transient)
  }

  const addEffect: Flow['addEffect'] = (branch, effect, after) => {
    const at = select(branches, branch)
    const { recipe, bypassed } = selectedBranch(at)
    selectBranch(branch)
    if (recipe.post.some(({ id }) => id === effect)) {
      toast(`This branch has ${registry.post.find(({ id }) => id === effect)!.label} already.`, { id: 'effect' })
      return
    }
    step(branch, effect, 'on')
    const node = `${branch}:effect:${effect}`
    const added = bypassed?.find(({ id }) => id === effect) ?? parseRecipe({ ...recipe, post: [{ id: effect }] }).post[0]!
    const next = graphWith(branch, (now) => ({ ...now, post: ordered([...now.post, added]) }))
    // After the output there is nothing, so a drop on it asks for the end of the chain.
    const anchor = after?.endsWith(':output') ? predecessor(graph, after) : after
    setNoted(anchor !== undefined && predecessor(next, node) !== anchor ? node : undefined)
    setChosen(node)
    setWanted(node)
  }

  const addMergeEffect: Flow['addMergeEffect'] = (merge, effect, after) => {
    const { post } = mergeById(branches, merge)!
    if (post.some(({ id }) => id === effect)) {
      toast(`This merge has ${registry.post.find(({ id }) => id === effect)!.label} already.`, { id: 'effect' })
      return
    }
    onBranches((now) => mergeEffect(now, merge, effect, 'on'))
    const node = `${merge}:effect:${effect}`
    const next = graphOf(mergeEffect(branches, merge, effect, 'on'))
    const anchor = after?.endsWith(':output') ? predecessor(graph, after) : after
    setNoted(anchor !== undefined && predecessor(next, node) !== anchor ? node : undefined)
    setChosen(node)
    setWanted(node)
  }

  /** Forgets where the nodes of a branch were, so that a new one is laid out. */
  const unplaced = (branch: number) => onPositions((now) => Object.fromEntries(Object.entries(now).filter(([id]) => !id.startsWith(`${branch}:`))))

  const branchWith = (recipe: Recipe, source: Source) => {
    if (branches.list.length >= mostBranches) {
      toast('A photo has four branches at most.', { id: 'branches' })
      return
    }
    const id = added(branches, { recipe, source }).selected
    unplaced(id)
    onBranches((now) => added(now, { recipe, source }))
    setWanted(`${id}:style:0`)
    setChosen(`${id}:style:0`)
  }

  const replaceEffect: Flow['replaceEffect'] = (branch, effect, other) => {
    const { recipe, bypassed } = selectedBranch(select(branches, branch))
    const next = bypassed?.find(({ id }) => id === other) ?? parseRecipe({ ...recipe, post: [{ id: other }] }).post[0]!
    change(branch, (now) => withStep(withoutStep(now, effect), next))
    const node = `${branch}:effect:${other}`
    setNoted(undefined)
    setChosen(node)
    setWanted(node)
  }

  const flow: Flow = {
    ...props,
    graph,
    previews,
    attach,
    retry,
    chooseMotion: (branch, id) => {
      selectBranch(branch)
      if (id === undefined) return onChange(motionless)
      const { recipe } = motions.find((each) => each.id === id)!
      onApply({ recipe, source: { kind: 'look', id } })
      if (!reducedMotion()) props.clock.restart()
    },
    noted,
    change,
    addEffect,
    addMergeEffect,
    merge: (update, transient) => onBranches(update, transient),
    addMask: (merge, mask) => {
      onBranches((now) => setMerge(now, merge, { mask }))
      setWanted(`${merge}:mask`)
      setChosen(`${merge}:mask`)
    },
    combine: (first, second) => {
      // A number that a deleted node had is free again; what was placed under it is not the merge's.
      unplaced(Math.max(...nodeIds(branches)) + 1)
      onBranches((now) => merged(now, first, second))
    },
    replaceEffect,
    addBranch: (style) => {
      const { adjust, faceDetail } = selectedBranch(branches).recipe
      const recipe = parseRecipe({ version: 1, style: { id: style }, adjust, faceDetail })
      branchWith(recipe, sourceOf(styleById(style).label, recipe))
    },
    addLayer: (branch, style) => {
      change(branch, (now) => addedLayer(now, nextLayer(now, parseRecipe({ version: 1, style: { id: style }, color: now.color }), props.cutout.masked)))
      setWanted(`${branch}:style:${stackOf(selectedBranch(select(branches, branch)).recipe).length}`)
    },
    addText: (branch) => change(branch, (now) => addedText(now, newText(0.5, 0.5))),
    join: (join) => {
      onBranches((now) => joined(now, join, props.cutout.masked))
    },
    remove: (id) => {
      const taken = removal(graph, branches, id)
      if (!taken) return
      // The focus moves to what led to the node, which stays unless the whole branch goes.
      const before = predecessor(graph, id)
      if ('merge' in taken) {
        const { merge } = taken
        if (taken.kind === 'unmerge') {
          onBranches((now) => unmerged(now, merge))
          setWanted(`${mergeById(branches, merge)!.inputs[0]}:output`)
        } else if (taken.kind === 'mask') {
          onBranches((now) => setMerge(now, merge, { mask: null }))
          setWanted(`${merge}:merge`)
        } else {
          onBranches((now) => mergeEffect(now, merge, taken.effect, 'gone'))
          setWanted(before)
        }
      } else if (taken.kind === 'branch') {
        onBranches((now) => removed(now, taken.branch))
        setWanted('adjust')
      } else {
        if (taken.kind === 'effect') step(taken.branch, taken.effect, 'gone')
        else change(taken.branch, taken.update)
        setWanted(before)
      }
      setChosen(undefined)
    },
  }

  /** Pans to a control that the keyboard reaches outside of the view; a node itself the library sees to. */
  const onFocus = ({ target }: FocusEvent) => {
    if (target.classList.contains('react-flow__node') || !target.closest('.react-flow__node') || !target.matches(':focus-visible')) return
    // In the frame after, when the settings of the node have scrolled to it.
    requestAnimationFrame(() => {
      const view = room.current!.getBoundingClientRect()
      const control = target.getBoundingClientRect()
      /** How far to move so that the control lies between the two edges, its start first. */
      const into = (from: number, to: number, start: number, end: number) => (start < from ? from - start : end > to ? Math.max(from - start, to - end) : 0)
      const x = into(view.left + 24, view.right - 24, control.left, control.right)
      const y = into(view.top + 24, view.bottom - 96, control.top, control.bottom)
      if (!x && !y) return
      const now = reactFlow.getViewport()
      void reactFlow.setViewport({ x: now.x + x, y: now.y + y, zoom: now.zoom })
    })
  }

  const [store] = useState(() => createFlowStore(flow))
  useLayoutEffect(() => store.set(flow))

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Delete' && event.key !== 'Backspace') return
    const target = event.target as Element
    if (!target.classList.contains('react-flow__node')) return
    event.preventDefault()
    flow.remove(target.getAttribute('data-id')!)
  }

  const carries = (event: DragEvent) => [lookType, effectType].some((type) => event.dataTransfer.types.includes(type))

  const onDrop = (event: DragEvent) => {
    if (!carries(event)) return
    event.preventDefault()
    const id = (event.target as Element).closest('.react-flow__node')?.getAttribute('data-id') ?? undefined
    const node = id === undefined ? undefined : branchOf(id)
    const effect = event.dataTransfer.getData(effectType)
    const merge = id === undefined ? undefined : mergeOf(id)
    if (effect && merge) return addMergeEffect(merge.merge, effect, merge.id)
    if (effect) return addEffect(node?.branch ?? branches.selected, effect, node?.id)
    const [kind, lookId] = event.dataTransfer.getData(lookType).split(':') as [Source['kind'], string]
    const look = lookOf({ kind, id: lookId })
    if (!look) return
    if (id === undefined) return branchWith(look.recipe, look.source)
    if (node?.type !== 'style') return
    selectBranch(node.branch, node.index)
    // Of several layers the look takes one; a single one it takes whole, with its effects.
    if (stackOf(selectedBranch(select(branches, node.branch)).recipe).length > 1) onChange((now) => withLook(now, node.index, look.recipe))
    else onApply(look)
  }

  const onConnectEnd: OnConnectEnd = (event, { fromHandle, toNode, toHandle, isValid }) => {
    if (toNode) {
      // What is refused says why.
      const wired = !isValid && fromHandle && wiring(graph, branches, fromHandle.nodeId, toNode.id, toHandle?.id)
      if (wired && 'refused' in wired) toast(wired.refused, { id: 'merge' })
      return
    }
    if (fromHandle?.type !== 'source') return
    const { clientX, clientY } = 'changedTouches' in event ? event.changedTouches[0]! : event
    const from = fromHandle.nodeId
    if (from !== 'adjust' && !branchOf(from) && !mergeOf(from)) return
    if (from === 'adjust' && branches.list.length >= mostBranches) return
    setOffer({ from, x: clientX, y: clientY })
  }

  const offering = offer && branchOf(offer.from)
  const merging = offer && mergeOf(offer.from)
  const finished = offer && finishedBy(graph, offer.from)

  const connect = (source: string, target: string, handle: string | null | undefined) => {
    const join = joining(graph, branches, source, target)
    if (join) return flow.join(join)
    const wired = wiring(graph, branches, source, target, handle)
    if (!wired || 'refused' in wired) return
    if ('merge' in wired) flow.combine(...wired.merge)
    else onBranches((now) => rewired(now, wired.rewire.merge, wired.rewire.slot, wired.rewire.from))
  }

  return (
    <FlowStoreContext value={store}>
      <FlowContext value={flow}>
        <div
          className="relative flex size-full min-h-0 flex-col"
          onDragOver={(event) => carries(event) && event.preventDefault()}
          onDrop={onDrop}
        >
          <div ref={room} role="group" aria-label="Flow" className="min-h-0 flex-1" onKeyDown={onKeyDown} onFocus={onFocus}>
            <ReactFlow
              nodes={nodes}
              edges={edges}
              nodeTypes={nodeTypes}
              forceColorMode={props.theme}
              minZoom={minZoom}
              maxZoom={maxZoom}
              deleteKeyCode={null}
              selectionKeyCode={null}
              multiSelectionKeyCode={null}
              edgesFocusable={false}
              onNodesChange={onNodesChange}
            onNodeDragStop={(_, __, moved) => {
              onPositions((now) => ({ ...now, ...Object.fromEntries(moved.map(({ id, position }) => [id, position])) }))
              setDragged({})
            }}
              isValidConnection={({ source, target, targetHandle }) => {
                const wired = wiring(graph, branches, source, target, targetHandle)
                return joining(graph, branches, source, target) !== undefined || (wired !== undefined && !('refused' in wired))
              }}
              onConnect={({ source, target, targetHandle }) => connect(source, target, targetHandle)}
              onConnectEnd={onConnectEnd}
              onViewportChange={({ zoom }) => onZoom(zoom)}
              onInit={(instance) => onZoom(instance.getZoom())}
            >
              <Background variant={BackgroundVariant.Dots} gap={20} size={1.5} />
            </ReactFlow>
          </div>
          <div className="@container pointer-events-none absolute inset-x-0 bottom-0 flex flex-col items-center gap-2 pb-4.5 short:pb-2">
            {playable && (
              <PlayBar clock={props.clock} seconds={secondsOf(pictureOf(branches, shownOutput(branches)))} className="pointer-events-auto max-w-[calc(100%-2rem)] rounded-lg border bg-background p-1.5 shadow-lg" />
            )}
            <ActionBar className="pointer-events-auto">
              {props.looks && (
                <Button variant="ghost" className="text-foreground" aria-expanded={props.looks.open} data-looks-toggle onClick={props.looks.onToggle}>
                  <LayoutGridIcon />
                  <span className="sr-only">Looks</span>
                </Button>
              )}
              <DropdownMenu>
                <DropdownMenuTrigger render={<Button variant="ghost" className="text-foreground" />} disabled={props.disabled}>
                  <PlusIcon />
                  Add node
                </DropdownMenuTrigger>
                <DropdownMenuContent side="top" align="center">
                  <AddItems />
                </DropdownMenuContent>
              </DropdownMenu>
              <Button
                variant="ghost"
                className="text-foreground"
                onClick={() => {
                  onPositions(() => ({}))
                  requestAnimationFrame(fit)
                }}
              >
                <WandSparklesIcon />
                Tidy up
              </Button>
              <Button variant="ghost" className="text-foreground" onClick={fit}>
                <MaximizeIcon />
                Fit
              </Button>
              <Button disabled={!props.onExport} onClick={props.onExport}>
                <DownloadIcon />
                Export
              </Button>
            </ActionBar>
          </div>
          {props.status}
          {offer && (
            <DropdownMenu open onOpenChange={(open) => !open && setOffer(undefined)}>
              <DropdownMenuContent anchor={{ getBoundingClientRect: () => new DOMRect(offer.x, offer.y) }} onClick={() => setOffer(undefined)}>
                {finished !== undefined ? (
                  <MergeWithItems from={finished} />
                ) : offering ? (
                  <EffectItems branch={offering.branch} after={offering.id} />
                ) : merging ? (
                  <MergeEffectItems merge={merging.merge} />
                ) : (
                  <StyleItems onChoose={flow.addBranch} />
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </FlowContext>
    </FlowStoreContext>
  )
}

export default function FlowView(props: Props) {
  return (
    <ReactFlowProvider>
      <Canvas {...props} />
    </ReactFlowProvider>
  )
}
