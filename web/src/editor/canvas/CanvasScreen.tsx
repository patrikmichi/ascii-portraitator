/** The canvas of nodes: what is added, wired and set freely, with a picture on every node. */
import {
  Background,
  BackgroundVariant,
  MiniMap,
  Panel,
  ReactFlow,
  ReactFlowProvider,
  useConnection,
  useReactFlow,
  useReactFlowStoreApi,
  useViewportStore,
  type Edge,
  type NodeChangeset,
  type OnConnectEnd,
  type OnNodeDrag,
} from '@xyflow/react'
import { ClipboardPasteIcon, CopyIcon, CopyPlusIcon, DownloadIcon, LayoutGridIcon, MaximizeIcon, PlusIcon, SquareDashedMousePointerIcon, Trash2Icon, UnplugIcon, XIcon } from 'lucide-react'
import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent, type Ref } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { useMedia } from '@/lib/media'
import type { Bitmap, Graph, PortType } from '../../engine'
import { loopOf, outputOf } from '../../engine'
import { encodePng, exportSize } from '../../export'
import { looks as builtIn } from '../../looks'
import { ActionBar } from '../ActionBar'
import { IconButton } from '../IconButton'
import { stackedScreen } from '../layout'
import { reducedMotion, type Clock } from '../motion/clock'
import { PlayBar } from '../motion/PlayBar'
import { usePlaying } from '../motion/useClock'
import type { EditorPhoto } from '../photo'
import { maxZoom, minZoom } from '../view'
import { AddList, entryType } from './AddList'
import { CanvasNode, type CardData, type CardNode } from './CanvasNode'
import { entriesFor, fitting, type CanvasLook, type Entry, type Fitting } from './catalog'
import { addEntry, copied, joinMerge, loose, pasted, restyle, rewired, settled, switched, withGraph, type Added, type Clip, type Seen, type Target } from './changes'
import { CardContext, type CardActions, type Cards, type Uncut } from './context'
import './canvas.css'
import { paper, type Example } from './starters'
import { Examples } from './Examples'
import { namesOf, portName } from './describe'
import { connect, connectByHand, disconnect, freePort, insert, portsOf, refusal, remove, wiresInto, type Wire } from './edit'
import { cardWidth, shiftInto, leftToRight, placesOf } from './layout'
import { bringsMotion } from './nodeRecipes'
import { NodeSettings, type Backdrop } from './NodeSettings'
import type { Canvas, Place } from './types'
import { usePreviews } from './usePreviews'

export interface CanvasScreenProps {
  canvas: Canvas
  /** Another with every change of what an Undo takes back, of the canvas or beside it. */
  revision: unknown
  /** The photo as it is drawn: with its cutout in `mask`, its crop, turn and faces. */
  photo: EditorPhoto | undefined
  /** The user's pictures by the names that image nodes give them. */
  pictures: Readonly<Record<string, Bitmap>>
  /** The names of those whose files could not be opened. */
  unopened?: ReadonlySet<string> | undefined
  /** The names of those still being decoded. */
  opening?: ReadonlySet<string> | undefined
  /** The time of the motion, which plays or stands. */
  clock: Clock
  theme: 'light' | 'dark'
  /** Saved looks, listed and dragged beside the built-in ones. Their ids are told apart by `kind`. */
  presets?: readonly CanvasLook[] | undefined
  /** The ids of the looks marked as favorites. */
  favorites?: readonly string[] | undefined
  /** The small copy of the photo that Studio draws its looks on, whose thumbnails are shared. */
  sampled?: EditorPhoto | undefined
  disabled?: boolean | undefined
  /**
   * `transient` changes replace one another, as of a slider being dragged: the next change that is
   * not ends the undo step, and may hold the same canvas as the last.
   */
  onChange(canvas: Canvas, transient: boolean): void
  /** What can be done about a photo without a cutout. */
  uncut?: Uncut | undefined
  /** Keeps a picture of the user's, and gives the name it is kept under, of at most 40 characters. */
  onAddPicture(file: File): Promise<string>
  /** Chooses and removes the background picture of your own, which `photo.picture` holds. */
  backdrop: Backdrop
  /** Exports the picture of an export node: the graph with that node as its output. */
  onExport(node: string): void
  /** Exports the shown picture; absent while there is none. */
  onExportShown?: (() => void) | undefined
  /** Asks for a photo to open. */
  onOpenPhoto(): void
  onUndo(): void
  /** Screen pixels for each canvas pixel. */
  onZoom(zoom: number): void
  /** Lets the top bar zoom the canvas. */
  controls?: Ref<CanvasControls> | undefined
}

export interface CanvasControls {
  /** Without a level the whole canvas is shown. */
  zoom(level: number | undefined): void
}

const builtInLooks: readonly CanvasLook[] = builtIn.map(({ id, name, recipe }) => ({ kind: 'look', id, name, recipe }))

const nodeTypes = { card: CanvasNode }
const noPictures: ReadonlyMap<string, string> = new Map()

/** Where the Add menu stands, and what it offers. */
interface Menu {
  target: Target
  fitting?: Fitting
}

/** The smallest zoom at which the words on a card are read. */
const legibleZoom = 0.8

/** Tells how far the canvas is zoomed in. */
function Zoomed({ onZoom }: { onZoom(zoom: number): void }) {
  const zoom = useViewportStore((state) => state.transform[2])
  useEffect(() => onZoom(zoom), [zoom, onZoom])
  return null
}

/** Why the wire being dragged cannot be, at the top of the canvas while the pointer is on a port. */
function Refusal({ graph }: { graph: Graph }) {
  const why = useConnection((connection) => {
    const { inProgress, isValid, fromHandle, toHandle } = connection
    if (!inProgress || isValid !== false || !toHandle || !fromHandle || fromHandle.type === toHandle.type) return
    const [from, to] = fromHandle.type === 'source' ? [fromHandle, toHandle] : [toHandle, fromHandle]
    return refusal(graph, { from: from.nodeId, to: to.nodeId, port: to.id! })
  })
  return (
    <Panel position="top-center">
      <p role="status" className={why ? 'rounded-md border border-destructive bg-popover px-3 py-1.5 text-xs shadow-md' : 'sr-only'}>
        {why}
      </p>
    </Panel>
  )
}

/** The id of the wire under a point of the window. */
const edgeAt = (x: number, y: number) =>
  document
    .elementsFromPoint(x, y)
    .map((element) => element.closest('.react-flow__edge'))
    .find(Boolean)
    ?.getAttribute('data-id') ?? undefined

const typing = 'input, textarea, select, [contenteditable], [data-own-keys], [role="combobox"], [role="menu"], [role="dialog"], [role="listbox"], [role="slider"]'

function Screen({ canvas, revision, photo, pictures, unopened, opening, clock, theme, presets, favorites, sampled, uncut, disabled = false, onChange, onAddPicture, backdrop, onExport, onExportShown, onOpenPhoto, onUndo, onZoom, controls }: CanvasScreenProps) {
  const reactFlow = useReactFlow()
  const { optionsStore } = useReactFlowStoreApi()
  const stacked = useMedia(stackedScreen)
  const { graph, positions } = canvas
  const names = useMemo(() => (graph.nodes.length ? namesOf(graph) : noPictures), [graph])
  const places = useMemo(() => placesOf({ graph, positions }), [graph, positions])
  const entries = useMemo(() => entriesFor([...(presets ?? []), ...builtInLooks], favorites), [presets, favorites])

  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const [wire, setWire] = useState<string>()
  const [dragged, setDragged] = useState<Readonly<Record<string, Place>>>({})
  const [sizes, setSizes] = useState<Readonly<Record<string, { width: number; height: number }>>>({})
  const [menu, setMenu] = useState<Menu>()
  const [several, setSeveral] = useState(false)
  const [sheetShut, setSheetShut] = useState(false)
  const [said, setSaid] = useState('')
  const [wanted, setWanted] = useState<string>()
  const [clip, setClip] = useState<Clip>()
  const room = useRef<HTMLDivElement>(null)
  /** Whether nodes have been moved and the step of the move has not ended. */
  const moving = useRef(false)
  /** Whether the focus was last on something of the canvas. */
  const within = useRef(false)
  /** What had the focus when the menu was opened, which gets it back. */
  const opener = useRef<HTMLElement>(null)
  const pointer = useRef<Place>(undefined)
  /** The node just added, which is to be shown large enough to read. */
  const arrived = useRef<string>(undefined)
  /** The toast that offers to take an example back, and the work as the example left it, once drawn. */
  const replacing = useRef<{ toast: number | string; revision?: unknown }>(undefined)

  /** The canvas as last given or passed on, which a change builds on. */
  const latest = useRef(canvas)
  useLayoutEffect(() => {
    latest.current = canvas
  }, [canvas])

  // What is selected may have gone by an undo or a change elsewhere.
  const chosen = useMemo(() => [...selected].filter((id) => names.has(id)), [selected, names])

  const apply = useCallback(
    (next: Canvas, transient = false) => {
      if (disabled) return
      const after = settled(latest.current, next)
      latest.current = after
      if (!transient) moving.current = false
      onChange(after, transient)
    },
    [disabled, onChange],
  )
  const commit = useCallback(() => onChange(latest.current, false), [onChange])
  const settle = () => {
    if (!moving.current) return
    moving.current = false
    commit()
  }
  /**
   * Brings a node and its ports into sight, and all the others with it where they fit at this zoom.
   * The view moves no further than that takes.
   */
  const reveal = useCallback(
    (places: Record<string, Place>, id: string) => {
      const size = room.current!.getBoundingClientRect()
      const { x, y, zoom } = reactFlow.getViewport()
      const spanOf = (ids: readonly string[]) => {
        const boxes = ids.map((each) => ({ ...places[each]!, height: reactFlow.getNode(each)?.measured?.height ?? 0 }))
        return {
          left: x + zoom * Math.min(...boxes.map((box) => box.x)),
          right: x + zoom * Math.max(...boxes.map((box) => box.x + cardWidth)),
          top: y + zoom * Math.min(...boxes.map((box) => box.y)),
          bottom: y + zoom * Math.max(...boxes.map((box) => box.y + box.height)),
        }
      }
      const all = spanOf(Object.keys(places))
      const span = all.right - all.left <= size.width - 32 && all.bottom - all.top <= size.height - 32 ? all : spanOf([id])
      let dx = shiftInto(span.left, span.right, size.width)
      let dy = shiftInto(span.top, span.bottom, size.height)
      // The map lies over a corner: out from under it, the shorter way of the two.
      const map = room.current!.querySelector('.react-flow__minimap')?.getBoundingClientRect()
      const node = spanOf([id])
      if (map) {
        const left = map.left - size.left - 8 - node.right - dx
        const up = map.top - size.top - 8 - node.bottom - dy
        if (left < 0 && up < 0) {
          if (up >= left && node.top + dy + up >= 0) dy += up
          else dx += left
        }
      }
      if (dx || dy) void reactFlow.setViewport({ x: x + dx, y: y + dy, zoom }, { duration: reducedMotion() ? 0 : 200 })
    },
    [reactFlow],
  )
  /** The canvas with another graph; what that moved out of sight is brought back into it. */
  const rewire = useCallback(
    (before: Canvas, graph: Graph) => {
      const after = rewired(before, graph)
      const stood = placesOf(before)
      const moved = Object.entries(after.positions).find(([id, { x }]) => stood[id] && stood[id].x !== x)
      if (moved) reveal(placesOf(after), moved[0])
      return after
    },
    [reveal],
  )
  const changeGraph = useCallback((next: Graph, transient?: boolean) => apply(rewire(latest.current, next), transient), [apply, rewire])

  const nodeElement = (id: string | undefined) => (id ? room.current?.querySelector<HTMLElement>(`.react-flow__node[data-id="${CSS.escape(id)}"]`) : null)
  const focus = (id?: string) => (nodeElement(id) ?? room.current)?.focus({ preventScroll: true })

  const centre = (): Place => {
    const box = room.current!.getBoundingClientRect()
    const at = reactFlow.screenToFlowPosition({ x: box.left + box.width / 2, y: box.top + box.height / 2 })
    return { x: at.x - cardWidth / 2, y: at.y - 100 }
  }

  /** What is in sight of the canvas, for what is added to be put in. */
  const inSight = (): Seen => {
    const { left, top, right, bottom } = room.current!.getBoundingClientRect()
    const from = reactFlow.screenToFlowPosition({ x: left + 8, y: top + 8 })
    const to = reactFlow.screenToFlowPosition({ x: right - 8, y: bottom - 8 })
    return { view: { ...from, width: to.x - from.x, height: to.y - from.y }, sizes }
  }

  const select = (ids: readonly string[]) => {
    setSelected(new Set(ids))
    setWire(undefined)
    setSheetShut(false)
  }

  /** Shows what was added, or says why nothing was. */
  const took = (result: Added | string, verb = 'Added') => {
    if (typeof result === 'string') return void toast(result, { id: 'canvas' })
    apply(result.canvas)
    select(result.ids)
    // Until what was added takes the focus, keys are for it and not for the node left behind.
    focus()
    setWanted(result.ids.at(-1))
    arrived.current = result.ids.at(-1)
    const added = namesOf(result.canvas.graph)
    setSaid(`${verb} ${result.ids.map((id) => added.get(id)).join(', ')}.`)
  }

  /** Something was set moving by hand. */
  const startMotion = useCallback(() => {
    if (!reducedMotion()) clock.play()
  }, [clock])

  const choose = (entry: Entry, { target }: Menu) => {
    setMenu(undefined)
    const added = addEntry(latest.current, entry, target, inSight())
    took(added)
    // What brings a motion plays it.
    const brought = typeof added === 'string' ? [] : added.canvas.graph.nodes.filter(({ id }) => added.ids.includes(id))
    if (brought.some(bringsMotion) && !reducedMotion()) clock.restart()
  }

  const removeAll = (ids: readonly string[]) => {
    if (!ids.length) return
    const gone = ids.map((id) => names.get(id)).join(', ')
    apply(withGraph(latest.current, remove(latest.current.graph, ids)))
    select([])
    setSaid(`Deleted ${gone}.`)
    focus()
  }

  const copyAll = (ids: readonly string[]) => {
    if (!ids.length) return
    setClip(copied(latest.current, ids))
    setSaid(`Copied ${ids.map((id) => names.get(id)).join(', ')}.`)
  }

  const paste = (of: Clip | undefined) => of && took(pasted(latest.current, of, inSight()), 'Pasted')
  const duplicate = (ids: readonly string[]) => ids.length && paste(copied(latest.current, ids))

  const link = (to: Wire) => {
    const why = refusal(latest.current.graph, to)
    if (why) return void toast(why, { id: 'wire' })
    apply(rewire(latest.current, connectByHand(latest.current.graph, to)))
    const node = latest.current.graph.nodes.find((each) => each.id === to.to)!
    setSaid(`Wired ${names.get(to.from)} into ${portName(node, to.port).toLowerCase()} of ${names.get(to.to)}.`)
  }

  const actions: CardActions = {
    wirePhoto(id) {
      const found = latest.current.graph.nodes.find((node) => node.type === 'photo')
      let next = latest.current
      let photoId = found?.id
      if (!photoId) {
        const beside = placesOf(next)[id]!
        const added = addEntry(next, entries.find((entry) => entry.key === 'photo')!, { at: { x: beside.x - cardWidth - 60, y: beside.y } }, inSight())
        if (typeof added === 'string') return void toast(added, { id: 'canvas' })
        ;[next, photoId] = [added.canvas, added.ids[0]!]
      }
      const port = freePort(next.graph, id, 'picture')
      if (!port) return
      apply(rewire(next, connect(next.graph, { from: photoId, to: id, port: port.id })))
      // The button goes with the need for it.
      setWanted(id)
    },
    exportNode: onExport,
    duplicate: (id) => void duplicate([id]),
    copy: (id) => copyAll([id]),
    remove: (id) => removeAll([id]),
    show: (id) => apply({ ...latest.current, graph: { ...latest.current.graph, output: id } }),
    edit: (id) => apply({ ...latest.current, chosen: id }),
    toggle: (id) => apply(withGraph(latest.current, switched(latest.current.graph, id))),
    openPhoto: onOpenPhoto,
  }
  const current = useRef(actions)
  useLayoutEffect(() => {
    current.current = actions
  })
  /** One object for as long as the canvas stands, so that a change draws no card for it. */
  const [stable] = useState(
    (): CardActions => ({
      wirePhoto: (id) => current.current.wirePhoto(id),
      exportNode: (id) => current.current.exportNode(id),
      duplicate: (id) => current.current.duplicate(id),
      copy: (id) => current.current.copy(id),
      remove: (id) => current.current.remove(id),
      show: (id) => current.current.show(id),
      edit: (id) => current.current.edit(id),
      toggle: (id) => current.current.toggle(id),
      openPhoto: () => current.current.openPhoto(),
    }),
  )

  /** Selected and shown first, then what is in sight, then the rest. */
  const rank = (id: string) => {
    if (selected.has(id) || id === graph.output) return 0
    const place = places[id]
    const box = room.current?.getBoundingClientRect()
    if (!place || !box) return 2
    const { x, y, zoom } = reactFlow.getViewport()
    const [left, top] = [place.x * zoom + x, place.y * zoom + y]
    return left < box.width && top < box.height && left + cardWidth * zoom > 0 && top + 300 * zoom > 0 ? 1 : 2
  }
  const { store: previews, retry } = usePreviews(graph, names, photo, pictures, unopened, opening, rank, clock)

  const playing = usePlaying(clock)
  // Of any node, so that the row of the controls does not come and go with what is selected.
  const animated = useMemo(() => graph.nodes.some(bringsMotion), [graph])
  const frame = photo ? exportSize('original', photo) : { width: 1, height: 1 }
  const height = Math.round(Math.min(170, (222 * frame.height) / frame.width))
  const width = Math.round(Math.min(222, (height * frame.width) / frame.height))
  const cards = useMemo((): Cards => ({ previews, retry, box: { width, height }, actions: stable, disabled, uncut }), [previews, retry, width, height, stable, disabled, uncut])

  /** Kept by node, so that the library draws again only the cards of which something changed. */
  const [built] = useState(() => new Map<string, { of: readonly unknown[]; node: CardNode }>())
  const nodes = leftToRight(graph, places).map((node): CardNode => {
    const { id } = node
    const name = names.get(id)!
    const position = dragged[id] ?? places[id]!
    const of = [node, name, position.x, position.y, selected.has(id), sizes[id], graph.output === id, canvas.chosen === id]
    const last = built.get(id)
    if (last && of.every((each, i) => each === last.of[i])) return last.node
    // A card that only moved or was selected keeps its data, and so is not drawn again.
    const [output, chosen] = [graph.output === id, canvas.chosen === id]
    const held = last?.node.data
    const data: CardData = held && held.node === node && held.name === name && held.output === output && held.chosen === chosen ? held : { node, name, output, chosen }
    const made: CardNode = {
      id,
      type: 'card',
      data,
      position,
      selected: selected.has(id),
      ariaLabel: name,
      ...(sizes[id] && { measured: sizes[id] }),
    }
    built.set(id, { of, node: made })
    return made
  })

  const wires = wiresInto(graph)
  const edges: Edge[] = wires.map(({ from, to, port }) => ({
    id: `${to}:${port}`,
    source: from,
    sourceHandle: 'out',
    target: to,
    targetHandle: port,
    selected: wire === `${to}:${port}`,
    className: port.startsWith('mask.') ? 'wire-mask' : '',
    focusable: false,
    interactionWidth: 24,
  }))
  const wireOf = (id: string | undefined) => wires.find(({ to, port }) => `${to}:${port}` === id)
  /** The selected wire, unless it has gone with a change made elsewhere. */
  const under = wireOf(wire)
  const cut = (of: Wire) => {
    changeGraph(disconnect(latest.current.graph, of))
    setWire(undefined)
  }

  const onNodesChange = (changes: NodeChangeset<CardNode>) => {
    const moved: Record<string, Place> = {}
    const landed: Record<string, Place> = {}
    for (const change of changes) {
      if (change.type === 'dimensions' && change.dimensions) {
        const { id, dimensions } = change
        setSizes((now) => (now[id]?.width === dimensions.width && now[id]?.height === dimensions.height ? now : { ...now, [id]: dimensions }))
      }
      if (change.type === 'position' && change.position) (change.dragging ? moved : landed)[change.id] = change.position
      // With several being gathered, a press on a node says itself whether it is in or out.
      if (change.type === 'select' && !several) {
        setSelected((now) => {
          const next = new Set(now)
          if (change.selected) next.add(change.id)
          else next.delete(change.id)
          return next
        })
        if (change.selected) {
          setWire(undefined)
          setSheetShut(false)
        }
      }
    }
    if (Object.keys(moved).length) setDragged((now) => ({ ...now, ...moved }))
    if (Object.keys(landed).length) {
      setDragged({})
      const now = latest.current
      const stood = placesOf(now)
      if (Object.entries(landed).every(([id, at]) => stood[id]?.x === at.x && stood[id]?.y === at.y)) return
      apply({ ...now, positions: { ...stood, ...landed } }, true)
      moving.current = !disabled
    }
  }

  /** A node with nothing wired to it, let go over a wire, goes in between. */
  const onNodeDragStop: OnNodeDrag<CardNode> = (event, node, together) => {
    const point = 'changedTouches' in event ? event.changedTouches[0]! : event
    const under = wireOf(edgeAt(point.clientX, point.clientY))
    if (!under || together.length > 1 || !loose(latest.current.graph, node.id)) return settle()
    const next = insert(latest.current.graph, node.id, under)
    if (next === latest.current.graph) return settle()
    // The view stays under the hand that has just let go.
    apply(rewired(latest.current, next))
    setSaid(`Put ${names.get(node.id)} between ${names.get(under.from)} and ${names.get(under.to)}.`)
  }

  const onConnectEnd: OnConnectEnd = (event, { fromHandle, toHandle, isValid }) => {
    if (!fromHandle || disabled) return
    const from = fromHandle.type === 'source'
    if (toHandle) {
      // What is refused says why.
      if (isValid === false && fromHandle.type !== toHandle.type) {
        const [a, b] = from ? [fromHandle, toHandle] : [toHandle, fromHandle]
        const why = refusal(latest.current.graph, { from: a.nodeId, to: b.nodeId, port: b.id! })
        if (why) toast(why, { id: 'wire' })
      }
      return
    }
    const { clientX, clientY } = 'changedTouches' in event ? event.changedTouches[0]! : event
    if (!document.elementFromPoint(clientX, clientY)?.classList.contains('react-flow__pane')) return
    const at = reactFlow.screenToFlowPosition({ x: clientX, y: clientY })
    const node = latest.current.graph.nodes.find((each) => each.id === fromHandle.nodeId)!
    if (from) {
      showMenu({ target: { at, exact: true, from: node.id }, fitting: { type: outputOf(node.type)!, end: 'takes' } })
    } else {
      const port = portsOf(node).find((each) => each.id === fromHandle.id)!
      showMenu({ target: { at: { x: at.x - cardWidth, y: at.y }, exact: true, into: { to: node.id, port: port.id } }, fitting: { type: port.type as PortType, end: 'gives' } })
    }
  }

  const showMenu = (next: Menu) => {
    const has = document.activeElement
    opener.current = has instanceof HTMLElement && has !== document.body ? has : null
    setMenu(next)
  }

  /** Focused by hand, since the dialog passes over what the tab key does not stop at. */
  const giveBack = () => {
    ;(opener.current?.isConnected ? opener.current : room.current)?.focus({ preventScroll: true })
    return false
  }

  const openMenu = (point?: Place) => {
    if (disabled) return
    showMenu({ target: point ? { at: reactFlow.screenToFlowPosition(point), exact: true } : { at: centre(), onward: true } })
  }

  const entryOf = (event: DragEvent) => {
    const key = event.dataTransfer.getData(entryType)
    return entries.find((entry) => entry.key === key)
  }

  const onDrop = (event: DragEvent) => {
    const entry = entryOf(event)
    if (!entry || disabled) return
    event.preventDefault()
    const dropped = reactFlow.screenToFlowPosition({ x: event.clientX, y: event.clientY })
    const at = { x: dropped.x - cardWidth / 2, y: dropped.y - 20 }
    const now = latest.current
    const id = (event.target as Element).closest('.react-flow__node')?.getAttribute('data-id')
    const node = now.graph.nodes.find((each) => each.id === id)
    if (!node) return took(addEntry(now, entry, { at, exact: true, wire: wireOf(edgeAt(event.clientX, event.clientY)) }))
    const changes = 'look' in entry ? 'style' : entry.type
    if (node.type === 'style' && changes === 'style') {
      const next = restyle(now, node.id, entry)
      if (next) return apply(next)
    }
    if (node.type === 'merge' && !('type' in entry && (entry.type === 'effect' || entry.type === 'adjust'))) return took(joinMerge(now, node.id, entry, at))
    // An effect let go over a node goes behind it, before what the node leads to.
    if ('type' in entry && (entry.type === 'effect' || entry.type === 'adjust') && outputOf(node.type) === 'picture') {
      const onward = wiresInto(now.graph).find((each) => each.from === node.id)
      return took(addEntry(now, entry, onward ? { at, wire: onward } : { at, from: node.id }))
    }
    took(addEntry(now, entry, { at }))
  }

  const toggle = (id: string) => {
    const next = new Set(selected)
    if (!next.delete(id)) next.add(id)
    setSelected(next)
    setSheetShut(false)
  }

  const onKeyDown = (event: KeyboardEvent) => {
    const target = event.target as Element
    if (target.closest(typing)) return
    // A move by the arrows is over before anything else is done.
    if (!event.key.startsWith('Arrow')) settle()
    const node = target.closest('.react-flow__node')?.getAttribute('data-id') ?? undefined
    /** The focused node alone, unless it is one of the selected. */
    const meant = node && !selected.has(node) ? [node] : chosen
    const command = event.ctrlKey || event.metaKey
    const key = event.key.toLowerCase()
    if (!command && (key === 'a' || key === '/')) openMenu(pointer.current)
    else if (command && key === 'a') select([...names.keys()])
    else if (command && key === 'c' && meant.length) copyAll(meant)
    else if (command && key === 'x' && meant.length) {
      copyAll(meant)
      removeAll(meant)
    } else if (command && key === 'v' && clip) paste(clip)
    else if (command && key === 'd' && meant.length) duplicate(meant)
    else if ((key === 'delete' || key === 'backspace') && (meant.length || under)) {
      if (under && !node) cut(under)
      else removeAll(meant)
    } else if (key === 'escape') select([])
    else if (several && node && (key === 'enter' || key === ' ') && target.classList.contains('react-flow__node')) toggle(node)
    else return
    event.preventDefault()
    event.stopPropagation()
  }

  const sheet = stacked && chosen.length > 0 && !sheetShut

  // Focus goes to what was added once the library has drawn it.
  useEffect(() => {
    if (!wanted || !sizes[wanted]) return
    const frame = requestAnimationFrame(() => {
      focus(wanted)
      setWanted(undefined)
      // Beside the sheet it is brought into sight with it.
      if (!stacked && places[wanted]) reveal(places, wanted)
    })
    return () => cancelAnimationFrame(frame)
  }, [wanted, sizes])

  // The sheet takes the lower half of the canvas, under which the node it is for must not be left.
  const sheetFor = sheet ? chosen.at(-1) : undefined
  // A node that was just added has no size at first.
  const sized = sheetFor !== undefined && sizes[sheetFor] !== undefined
  useEffect(() => {
    if (!sheetFor) return
    const centre = () => {
      const at = places[sheetFor]!
      const size = sizes[sheetFor]
      if (!size) return
      const added = arrived.current === sheetFor
      const zoom = added ? Math.max(reactFlow.getZoom(), legibleZoom) : reactFlow.getZoom()
      // One too high for what the sheet leaves keeps its ports, which are at its top, in sight.
      const below = added ? Math.min(size.height / 2, (room.current!.clientHeight / 2 - 12) / zoom) : size.height / 2
      arrived.current = undefined
      void reactFlow.setCenter(at.x + size.width / 2, at.y + below, { zoom })
    }
    // A frame later again, when the library has measured the canvas the sheet made smaller.
    let frame = requestAnimationFrame(() => (frame = requestAnimationFrame(centre)))
    return () => cancelAnimationFrame(frame)
  }, [sheetFor, sized])

  // What had the focus may be gone or disabled by a change, also by one made elsewhere.
  useEffect(() => {
    // A frame later, by which the browser has taken the focus from what is disabled.
    let frame = requestAnimationFrame(
      () =>
        (frame = requestAnimationFrame(() => {
          const has = document.activeElement
          if (within.current && (!has || has === document.body || has.matches(':disabled'))) focus()
        })),
    )
    return () => cancelAnimationFrame(frame)
  }, [graph, sheet])

  useEffect(() => {
    optionsStore.setState({ multiSelectionActive: several })
  }, [several, optionsStore])

  // A canvas that comes with nodes is shown whole once, when they have their sizes.
  const fitted = useRef(false)
  const fit = () => reactFlow.fitView({ padding: '32px', maxZoom: 1, minZoom })
  /** All of it, or on a narrow screen that cannot be read so, the shown node and what is around it. */
  const firstView = async () => {
    await fit()
    const shown = graph.output === undefined ? undefined : reactFlow.getNode(graph.output)
    if (!stacked || !shown || reactFlow.getZoom() >= legibleZoom) return
    const { width, height } = sizes[shown.id]!
    await reactFlow.setCenter(shown.position.x + width / 2, shown.position.y + height / 2, { zoom: legibleZoom })
  }
  useEffect(() => {
    if (fitted.current || !graph.nodes.every(({ id }) => sizes[id])) return
    fitted.current = true
    if (graph.nodes.length) void firstView()
  }, [graph, sizes])

  const withdraw = () => {
    if (!replacing.current) return
    toast.dismiss(replacing.current.toast)
    replacing.current = undefined
  }

  /** Puts an example in the place of what is on the canvas, as one step. */
  const startFrom = async (example: Example) => {
    setMenu(undefined)
    try {
      let added: string | undefined
      // A branch and not a conditional expression, which the compiler cannot take inside a `try`.
      if (example.needsPaper) added = await onAddPicture(new File([await encodePng(paper())], 'paper.png', { type: 'image/png' }))
      const graph = example.graph(added)
      const replaced = latest.current.graph.nodes.length > 0
      const view = reactFlow.getViewport()
      // Fitted once its nodes have been measured.
      fitted.current = false
      apply({ graph, positions: placesOf({ graph, positions: {} }) })
      select([])
      if (!replaced) return
      withdraw()
      // A toast of its own, since one still leaving would take a new one of the same name with it.
      const takeBack = () => {
        onUndo()
        void reactFlow.setViewport(view)
      }
      replacing.current = { toast: toast('Replaced the canvas with the example.', { action: { label: 'Undo', onClick: takeBack } }) }
    } catch (error) {
      console.warn('The example could not be opened', error)
      toast.error('This example could not be opened.')
    }
  }

  // A later change would be what the toast's Undo takes back, and Studio has an Undo of its own.
  useEffect(() => {
    const held = replacing.current
    if (!held) return
    if (held.revision === undefined) held.revision = revision
    else if (held.revision !== revision) withdraw()
  }, [revision])
  useEffect(() => () => withdraw(), [])

  useImperativeHandle(
    controls,
    (): CanvasControls => ({
      zoom: (level) => void (level === undefined ? reactFlow.fitView({ padding: '32px', maxZoom: 1, minZoom }) : reactFlow.zoomTo(level)),
    }),
    [reactFlow],
  )

  const one = chosen.length === 1 ? chosen[0] : undefined
  const shutSheet = () => {
    setSheetShut(true)
    focus(chosen.at(-1))
  }
  const settings =
    one && photo ? (
      <NodeSettings
        key={one}
        graph={graph}
        id={one}
        names={names}
        photo={photo}
        pictures={pictures}
        disabled={disabled}
        latest={() => latest.current.graph}
        change={changeGraph}
        commit={commit}
        onAddPicture={onAddPicture}
        backdrop={backdrop}
        onStarted={startMotion}
        onExport={() => onExport(one)}
        onDuplicate={() => duplicate([one])}
        onDelete={() => removeAll([one])}
        onClose={stacked ? shutSheet : undefined}
      />
    ) : (
      <div className="flex flex-col gap-3 p-4">
        <div className="flex items-center justify-between">
          <h2 className="text-[0.9375rem] font-semibold">{one ? names.get(one) : chosen.length ? `${chosen.length} nodes selected` : 'Settings'}</h2>
          {stacked && (
            <IconButton label="Close settings" size="icon-xs" className="pointer-coarse:size-11" onClick={shutSheet}>
              <XIcon />
            </IconButton>
          )}
        </div>
        {chosen.length ? (
          <>
            <Button variant="outline" disabled={disabled} onClick={() => duplicate(chosen)}>
              <CopyPlusIcon />
              Duplicate
            </Button>
            <Button variant="outline" disabled={disabled} onClick={() => removeAll(chosen)}>
              <Trash2Icon />
              Delete
            </Button>
          </>
        ) : (
          <>
            <p className="text-xs text-muted-foreground">Select a node to change its settings.</p>
            {graph.nodes.length > 0 && <Examples disabled={disabled} onChoose={startFrom} />}
          </>
        )}
      </div>
    )

  return (
    <CardContext value={cards}>
      <div
        className="flex size-full min-h-0 narrow:flex-col"
        onKeyDown={onKeyDown}
        onPointerDownCapture={settle}
        onKeyUp={(event) => event.key.startsWith('Arrow') && settle()}
        onFocus={() => (within.current = true)}
        onBlur={(event) => {
          if (!event.relatedTarget) return
          if (event.currentTarget.contains(event.relatedTarget)) return
          within.current = false
          settle()
        }}
      >
        {!stacked && (
          <nav aria-label="Nodes to add" className="flex w-56 shrink-0 flex-col border-r bg-background medium:w-48">
            <h2 className="px-3 pt-3 text-[0.9375rem] font-semibold">Add</h2>
            <AddList label="Search nodes" entries={entries} photo={sampled} onChoose={(entry) => choose(entry, { target: { at: centre(), onward: true } })} />
          </nav>
        )}
        <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
          {/* Stands over the titles of the cards. */}
          <h2 className="sr-only">Canvas</h2>
          <div
            ref={room}
            role="region"
            aria-label="Canvas"
            tabIndex={-1}
            className="min-h-0 flex-1 outline-none"
            onDragOver={(event) => event.dataTransfer.types.includes(entryType) && event.preventDefault()}
            onDrop={onDrop}
            onPointerMove={(event) => (pointer.current = { x: event.clientX, y: event.clientY })}
            onPointerLeave={() => (pointer.current = undefined)}
            onDoubleClick={(event) => (event.target as Element).classList.contains('react-flow__pane') && openMenu({ x: event.clientX, y: event.clientY })}
          >
            <ReactFlow
              nodes={nodes}
              edges={edges}
              nodeTypes={nodeTypes}
              forceColorMode={theme}
              minZoom={minZoom}
              maxZoom={maxZoom}
              // A wire stays under the cards also while it or its node is chosen.
              elevateEdgesOnSelect={false}
              zoomOnDoubleClick={false}
              deleteKeyCode={null}
              nodesConnectable={!disabled}
              nodesDraggable={!disabled}
              onNodesChange={onNodesChange}
              onNodeClick={(event, node) => {
                if (several) toggle(node.id)
                // A tap on a port begins a wire, for which the sheet would take the room.
                setSheetShut((event.target as Element).closest('.react-flow__handle') !== null)
              }}
              onNodeDragStop={onNodeDragStop}
              onSelectionDragStop={settle}
              onEdgeClick={(_, edge) => {
                setSelected(new Set())
                setWire(edge.id)
              }}
              onPaneClick={() => {
                if (!several) select([])
              }}
              isValidConnection={({ source, target, targetHandle }) => refusal(graph, { from: source, to: target, port: targetHandle! }) === undefined}
              onConnect={({ source, target, targetHandle }) => link({ from: source, to: target, port: targetHandle! })}
              onConnectEnd={onConnectEnd}
            >
              <Background variant={BackgroundVariant.Dots} gap={20} size={1.5} />
              <Refusal graph={graph} />
              <Zoomed onZoom={onZoom} />
              {!stacked && graph.nodes.length > 0 && <MiniMap pannable zoomable ariaLabel="Map of the canvas" />}
            </ReactFlow>
          </div>
          {!graph.nodes.length && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">
              <div className="pointer-events-auto flex max-w-sm flex-col items-center gap-3 rounded-xl border bg-card p-5 text-center shadow-md">
                <h2 className="text-[0.9375rem] font-semibold">Build a picture from nodes</h2>
                <p className="text-xs text-muted-foreground">
                  Add your photo, then styles. Drag from the dot on the right of one card to a dot on the left of another. A Merge lays two pictures into one.
                </p>
                <div className="flex flex-wrap justify-center gap-2">
                  <Button disabled={disabled} onClick={() => took(addEntry(latest.current, entries.find((entry) => entry.key === 'photo')!, { at: centre() }, inSight()))}>
                    Add the photo
                  </Button>
                  <Button variant="outline" disabled={disabled} onClick={() => openMenu()}>
                    Add a node
                  </Button>
                </div>
                <Examples disabled={disabled} onChoose={startFrom} />
              </div>
            </div>
          )}
          <div className="flex shrink-0 flex-col items-center gap-2 border-t p-2">
            {(animated || playing) && <PlayBar clock={clock} seconds={loopOf(graph)} />}
            <ActionBar className="justify-center border-0 p-0 shadow-none narrow:gap-0">
              <Button disabled={disabled} onClick={() => openMenu()}>
                <PlusIcon />
                <span className="narrow:sr-only">Add node</span>
              </Button>
              <IconButton label="Select several" aria-pressed={several} variant={several ? 'outline' : 'ghost'} onClick={() => setSeveral(!several)}>
                <SquareDashedMousePointerIcon />
              </IconButton>
              {/* A narrow bar has no room for all: duplicating does there what copying and pasting do. */}
              <IconButton label="Copy" className="narrow:hidden" disabled={!chosen.length} onClick={() => copyAll(chosen)}>
                <CopyIcon />
              </IconButton>
              <IconButton label="Paste" className="narrow:hidden" disabled={!clip || disabled} onClick={() => paste(clip)}>
                <ClipboardPasteIcon />
              </IconButton>
              <IconButton label="Duplicate" disabled={!chosen.length || disabled} onClick={() => duplicate(chosen)}>
                <CopyPlusIcon />
              </IconButton>
              <IconButton
                label={under && !chosen.length ? 'Remove wire' : 'Delete'}
                disabled={(!chosen.length && !under) || disabled}
                onClick={() => (chosen.length ? removeAll(chosen) : cut(under!))}
              >
                {under && !chosen.length ? <UnplugIcon /> : <Trash2Icon />}
              </IconButton>
              <IconButton
                label="Tidy up"
                disabled={disabled}
                onClick={() => {
                  apply({ ...latest.current, positions: placesOf({ graph: latest.current.graph, positions: {} }) })
                  requestAnimationFrame(() => void fit())
                }}
              >
                <LayoutGridIcon />
              </IconButton>
              <IconButton label="Fit" onClick={() => void fit()}>
                <MaximizeIcon />
              </IconButton>
              <IconButton label="Export" disabled={!onExportShown} onClick={onExportShown}>
                <DownloadIcon />
              </IconButton>
            </ActionBar>
          </div>
          <p role="status" className="sr-only">
            {said}
          </p>
        </div>
        {!stacked && (
          <aside aria-label="Node settings" className="flex w-(--inspector) shrink-0 flex-col overflow-y-auto border-l bg-background medium:w-62">
            {settings}
          </aside>
        )}
        {sheet && (
          <aside aria-label="Node settings" className="flex h-[50%] shrink-0 flex-col rounded-t-xl border-t bg-background shadow-lg">
            {settings}
          </aside>
        )}
      </div>
      <Dialog open={menu !== undefined} onOpenChange={(open) => !open && setMenu(undefined)}>
        <DialogContent showCloseButton={false} finalFocus={giveBack} className="flex h-[min(28rem,80dvh)] flex-col gap-0 p-0">
          <DialogTitle className="border-b px-3 py-2">{menu?.fitting ? 'Add a node that fits' : 'Add a node'}</DialogTitle>
          {menu && (
            <AddList
              autoFocus
              label="Search what to add"
              entries={menu.fitting ? fitting(entries, menu.fitting) : entries}
              photo={sampled}
              after={
                stacked && !menu.fitting && graph.nodes.length > 0 ? (
                  <div className="border-t p-3">
                    <Examples disabled={disabled} onChoose={startFrom} />
                  </div>
                ) : undefined
              }
              onChoose={(entry) => choose(entry, menu)}
            />
          )}
        </DialogContent>
      </Dialog>
    </CardContext>
  )
}

export function CanvasScreen(props: CanvasScreenProps) {
  return (
    <ReactFlowProvider>
      <Screen {...props} />
    </ReactFlowProvider>
  )
}
