import { useCallback, useEffect, useMemo, useReducer, useRef, useState, type DragEvent } from 'react'
import { toast } from 'sonner'
import { Toaster } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { useMedia } from '@/lib/media'
import { useTheme } from '@/lib/theme'
import { fonts, isGraph, isMerged, loadFont, maxTexts, type Graph, type Picturable, type Params, type Recipe, type Text } from '../engine'
import { registry, stylesIn } from '../effects'
import { looks as allLooks, motions, shuffle } from '../looks'
import type { CutMask, Mask } from '../masking/types'
import { cutDoc, initialDoc, lookDoc, looksFor, styleById } from './catalog'
import type { Brush } from './cutout/BrushBar'
import { CutoutSettings } from './cutout/CutoutSettings'
import { CutoutStatus } from './cutout/CutoutStatus'
import { ExportDialog } from './export/ExportDialog'
import { download } from './export/files'
import { baseName } from './export/formats'
import { paintOver } from './cutout/painter'
import { useBrushed } from './cutout/useBrushed'
import type { Stroke } from './cutout/mask'
import { useModels } from './cutout/models'
import { replaces } from './cutout/stale'
import { cutoutWanted, useCutout, type CutResult } from './cutout/useCutout'
import { foundMask } from './cutout/mask'
import type { Frame } from './frame/crop'
import { FrameSettings } from './frame/FrameSettings'
import { readBranches } from './document/old'
import { SidePicker } from './SidePicker'
import { committed, openedDoc, presetDoc, reduce, start, textsLeftOut, type Doc, type Source } from './history'
import { chainSaved } from './document/branches'
import { behind, chosenStyle } from './document/lens'
import type { Uncut } from './canvas/context'
import { namesOf } from './canvas/describe'
import { drawnAt, missingIn, pictureOfDoc, picturesBehind } from './document/picture'
import { CanvasLoader } from './canvas/CanvasLoader'
import type { CanvasControls } from './canvas/CanvasScreen'
import type { Canvas } from './canvas/types'
import { picturesOf } from './document/pictures'
import { decodedPictures, usePictures } from './document/usePictures'
import { savedNodes } from './document/saved'
import { canvasShown, showing, withCanvas } from './document/state'
import { showInPanel } from './inspector/showInPanel'
import { GuideContext, type GuideControl } from './guides/context'
import { hasGuides } from './guides/guidesOf'
import { withStep } from './inspector/steps'
import { contentField } from './text/TextSettings'
import { addedText, changedText, newText, removedText, textsOf, withTexts } from './text/texts'
import { HistogramPhoto } from './inspector/histogram'
import { PadPhoto } from './inspector/PointSetting'
import { withSetting } from './inspector/settings'
import { ClearDialog } from './keep/ClearDialog'
import { KeptNotice } from './keep/KeptNotice'
import type { State } from './keep/keeper'
import type { Session } from './keep/session'
import { useKeeping } from './keep/useKeeping'
import { Inspector } from './inspector/Inspector'
import { CancelChange, onDragsEnd, settleDrags } from './inspector/useDragged'
import type { Section } from './inspector/sections'
import { moveFocus, shortScreen } from './layout'
import { createClock, reducedMotion } from './motion/clock'
import { keepingMotion, motionless, moves, shownPhase, withLayeredMotionOf } from './motion/recipe'
import { looked, stackOf, withLook, withStack } from './layers/stack'
import { Looks } from './Looks'
import { onNewVersion } from './offline/register'
import { acceptedTypes, type EditorPhoto } from './photo'
import { arrived, type Arrival } from './project/arrival'
import { projectExtension, writeProject, type Project } from './project/file'
import { snapshot } from './project/snapshot'
import { loadFavorites, loadPresets, storeFavorites, storePresets, type Preset } from './presets'
import { ImportDialog, ShareDialog } from './project/ShareDialog'
import { holdsPictures, readLink, readLook } from './project/share'
import { SavePreset } from './SavePreset'
import { samples } from './samples'
import { ShortcutsDialog } from './ShortcutsDialog'
import { DropOverlay, Stage, type StyleError } from './Stage'
import { TopBar } from './TopBar'
import { usePhotos } from './usePhotos'
import { fitted, stepped } from './view'
import { meanLuminance } from './background/contrast'
import { decodePicture, pictureOf, type Picture } from './background/picture'
import { PictureError } from '../bitmap'
import { useDecoded } from './background/useDecoded'
import { turnedSize, upright, type Turned } from './frame/turn'
import { useRestedTurn } from './frame/useRestedTurn'

/** The looks and the ready-made motions, which a document may have started from. */
const everyLook = [...allLooks, ...motions]

/** The graph and its library are loaded when first asked for. */

const whole = ({ width, height }: { width: number; height: number }) => ({ x: 0, y: 0, width, height })

const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8)

/** Whether a key press belongs to text being typed, which has an undo of its own. */
const typing = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || target.matches('textarea, input:not([type="range"], [type="checkbox"], [type="radio"])'))

/** The small copies with their masks, so that each pair is one object and its thumbnails are drawn once. */
const cutCopies = new WeakMap<EditorPhoto, WeakMap<Mask, EditorPhoto>>()

function cutCopy(small: EditorPhoto, mask: CutMask): EditorPhoto {
  let copies = cutCopies.get(small)
  if (!copies) cutCopies.set(small, (copies = new WeakMap()))
  let copy = copies.get(mask)
  if (!copy) copies.set(mask, (copy = { ...small, mask: mask.small }))
  return copy
}

const carriesFiles = (event: DragEvent) => event.dataTransfer.types.includes('Files')

const pictureLost = () => void toast.error('The background picture could not be opened again. Choose it once more.')

/** The one toast that offers something for the last step, such as an Undo or the whole of a look. */
const offerId = 'layer-look'

const stylesOf = (graph: Graph | undefined) => {
  if (!graph) return []
  const drawn = graph.output === undefined ? undefined : behind(graph, graph.output)
  return graph.nodes.flatMap(({ id, type }) => (type === 'style' && (!drawn || drawn.has(id)) ? [id] : []))
}

/** The pictures of the export nodes, where there are several to export at once. */
const exportsOf = (graph: Graph) => {
  const found = graph.nodes.flatMap((node) => (node.type === 'export' ? (drawnAt(graph, node.id).picture ?? []) : []))
  return found.length > 1 ? found : undefined
}

export function App({ session }: { session: Session }) {
  /** The work of the visit before, as it was found when the tab was opened. */
  const [kept] = useState(() => (session.read.kind === 'work' ? session.read.work : undefined))
  const { theme, toggle } = useTheme()
  // The frame of an installed window takes the color of the page.
  useEffect(() => {
    const color = getComputedStyle(document.documentElement).getPropertyValue('--background').trim()
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', color)
  }, [theme])
  const [message, announce] = useState('')
  const [clock] = useState(() => createClock())
  const { current, sample, opening, problem, introducing, dismissIntro, openFile, openProject, openSample, openKept, lookFor, looking } = usePhotos(announce)
  const [history, dispatch] = useReducer(reduce, undefined, () => start(kept?.doc ?? (cutoutWanted() ? cutDoc : initialDoc)))
  const [presets, setPresets] = useState(loadPresets)
  const [favorites, setFavorites] = useState(loadFavorites)
  const [looksOpen, setLooksOpen] = useState(false)
  const shortLooks = useMedia(shortScreen)
  /** The name dialog: for the look in use, or for a saved one. */
  const [naming, setNaming] = useState<'new' | Preset>()
  const [dragging, setDragging] = useState(false)
  const [styleError, setStyleError] = useState<StyleError>()
  const depth = useRef(0)
  const input = useRef<HTMLInputElement>(null)

  const { present } = history
  /** The crop is being set on the stage, as one change that can still be given up. */
  const cropping = history.cropping === true
  const settled = committed(history)
  const [mode, setMode] = useState<'studio' | 'flow'>('studio')
  // There is no room for a graph on a phone.
  const flowing = mode === 'flow'
  /** The canvas holds more than one look: more than Studio's settings say. */
  const free = present.canvas !== undefined && !chainSaved(present.canvas)
  const styled = !free || chosenStyle(present.canvas!.graph, present.canvas!.chosen) !== undefined
  /** The styles that the shown picture is made of, and the one that Studio edits. */
  const sides = useMemo(() => stylesOf(present.canvas?.graph), [present.canvas?.graph])
  const side = present.canvas && chosenStyle(present.canvas.graph, present.canvas.chosen)
  /** Why the output gives no picture, if it gives none. */
  const lacking = missingIn(present)
  const { added, local, reload } = useModels()
  const providers = useMemo(() => [...added, ...(local?.providers ?? [])], [added, local])
  const cutout = useCutout(current, providers, announce)
  const [brush, setBrush] = useState<Brush>()
  const [exporting, setExporting] = useState(false)
  const [shared, setShared] = useState<Picturable>()
  const [importing, setImporting] = useState(false)
  const [listing, setListing] = useState(false)
  const [comparing, setComparing] = useState(false)
  const [holding, setHolding] = useState(false)
  const projectInput = useRef<HTMLInputElement>(null)
  const [section, setSection] = useState<Section>('style')
  /** The layer that the settings edit, and whether the background's row is chosen instead. */
  const [layer, setLayer] = useState(0)
  const [behind, setBehind] = useState(false)
  /** The text that is chosen, which its frame and its settings go by. */
  const [textAt, setTextAt] = useState<number>()
  /** Counts the calls for the field of a text's words. */
  const [writing, setWriting] = useState(0)
  /** The middle of what is in sight, where a new text goes. */
  const sight = useRef({ x: 0.5, y: 0.5 })
  const [view, setView] = useState(fitted)
  /** The zoom the stage shows the picture at, once it has drawn it. */
  const [zoom, setZoom] = useState<number>()

  const image = current?.photo.image
  /** The photo whose settings or look the user has touched since it was opened. */
  const [actedOn, setActedOn] = useState<ImageData>()
  const opened = useRef(image)
  useEffect(() => void (opened.current = image), [image])
  const act = useCallback(() => setActedOn(opened.current), [])
  const { strokes, frame, turn } = present
  const { pixels: picture, waiting: decoding, lost, show: showPicture } = useDecoded(present.picture, pictureLost)
  /** The picture that the settings have, unless it could not be opened again. */
  const held = lost ? undefined : present.picture
  // An angle being dragged tilts the picture, and is drawn once it rests.
  const drawnTurn = useRestedTurn(turn)
  // A face on its side is hardly found: a turned photo is looked at again.
  useEffect(() => lookFor(turn), [turn, lookFor])
  /** The turned picture's size, which the crop is in. */
  const size = image && turnedSize(image, turn)
  const change = useCallback(
    (update: (recipe: Recipe) => Recipe, transient?: boolean) => {
      act()
      dispatch({ type: 'edit', update, transient })
    },
    [act],
  )
  const commit = useCallback(() => dispatch({ type: 'commit' }), [])
  const cancel = useCallback(() => dispatch({ type: 'cancel' }), [])
  const travel = useCallback(
    (type: 'undo' | 'redo') => {
      settleDrags()
      act()
      dispatch({ type })
    },
    [act],
  )
  const undo = useCallback(() => travel('undo'), [travel])
  const latest = useRef(present)
  /** The offer in the toast, such as an Undo, and the step it was made at. */
  const offer = useRef<{ after?: Doc }>(undefined)
  /** Says why a look cannot be taken: the canvas has no style node in its picture to take it. */
  const refused = useCallback(() => {
    const { canvas } = latest.current
    if (!canvas || chosenStyle(canvas.graph, canvas.chosen) !== undefined) return false
    toast.error(missingIn(latest.current) ?? 'The canvas has no style node to set here.')
    return true
  }, [])
  /** Applies a whole picture, and says what of the texts on the one before did not fit into it. */
  const apply = useCallback(
    (doc: Doc, keepsMotion?: boolean) => {
      // A picture of several styles brings its own nodes.
      if (!doc.canvas && refused()) return false
      const left = textsLeftOut(doc, latest.current)
      dispatch({ type: 'apply', doc, ...(keepsMotion && { keepsMotion }) })
      if (!left) return true
      offer.current = {}
      toast(`Left out ${left} ${left === 1 ? 'text' : 'texts'}`, { id: offerId, cancel: undefined, action: { label: 'Undo', onClick: () => travel('undo') } })
      return true
    },
    [travel, refused],
  )
  const redo = useCallback(() => travel('redo'), [travel])
  const { result } = cutout
  const { mask, painting, failed: unpainted } = useBrushed(result, strokes)
  const hasCutout = cutout.transparent || mask !== undefined
  // The photo is shown as it is until its first cutout, unless the user wants a picture sooner.
  const waiting =
    cutout.on && !cutout.transparent && !result && actedOn !== image &&
    (cutout.run.status === 'idle' || cutout.run.status === 'running')
  // The looks that draw behind the person are offered as soon as a cutout is to be expected.
  const looks = looksFor(cutout.on || cutout.transparent)
  // One whose file cannot be opened is kept and saved with the others, and only not drawn.
  const { library, drawn: pictures, unread, undecoded, take: takePictures, keep: keepPictures } = usePictures(session.pictures ?? {}, present)
  const addPicture = useCallback(
    async (file: File) => {
      const pixels = await decodePicture(file)
      const name = newId()
      takePictures({ [name]: pixels })
      return name
    },
    [takePictures],
  )
  const photo = current && { ...current.photo, mask, crop: frame?.crop, turn: drawnTurn, picture, pictures }
  // What is still being made of the photo, which an export waits for.
  const cutting =
    current !== undefined && cutout.on && !cutout.transparent && (cutout.run.status === 'running' || (!result && cutout.run.status === 'idle'))
  const pending = current !== undefined && (decoding || painting || current.seeking || looking || cutting || undecoded.size > 0)
  // While the photo is still shown as it is, a file would not match what is on screen.
  /** Keeps the crop being set, if one is, before anything that takes the picture as it stands. */
  const finishCrop = useCallback(() => dispatch({ type: 'cropped' }), [])
  const loaded = current !== undefined
  /** The export node whose picture is asked for, where that is not the one Studio shows. */
  const [exportOf, setExportOf] = useState<string>()
  const openExport = useMemo(
    () =>
      loaded && !waiting
        ? () => {
            finishCrop()
            if (lacking) return void toast.error(lacking)
            // A picture file holds the frame on screen.
            clock.pause()
            setExportOf(undefined)
            setExporting(true)
          }
        : undefined,
    [loaded, waiting, finishCrop, clock, lacking],
  )
  const closeExport = useCallback(() => setExporting(false), [])

  /** The settings of a project whose photo is about to be shown. */
  const arriving = useRef<Arrival>(undefined)
  const { setOn } = cutout
  const restore = useCallback(
    ({ recipe, frame, turn, picture, pictureLeftOut, cutout, branches, positions, canvas, marks, pictures }: Project, image: ImageData) => {
      if (pictureLeftOut) toast.warning('The background picture of this project could not be opened. Saving the project again leaves it out.')
      // `readProject` decodes them as the background picture.
      if (pictures) takePictures(pictures as Record<string, ImageData | Picture>)
      const doc = openedDoc('Saved project', recipe, frame, turn, picture && pictureOf(picture))
      const source = (recipe: Recipe): Source => ({ kind: 'opened', id: '', opened: { name: 'Saved project', recipe } })
      const chosen = canvas?.chosen ?? ''
      arriving.current = {
        image,
        doc: canvas
          ? withCanvas(doc, canvas, { ...marks, [chosen]: { ...marks?.[chosen], source: doc.source } })
          : branches
            ? showing(doc, readBranches(branches, source), positions)
            : doc,
      }
      setOn(cutout)
    },
    [setOn, takePictures],
  )
  const [unopened, setUnopened] = useState(false)
  const bringKept = useCallback(() => {
    if (!kept) return
    void openKept(kept, (image) => {
      arriving.current = { image, doc: kept.doc }
      setOn(kept.cutout)
    }).then((shown) => shown === false && setUnopened(true))
  }, [kept, openKept, setOn])
  useEffect(bringKept, [bringKept])
  // A file that cannot be opened takes the place of nothing, also while the kept photo is still loading.
  useEffect(() => {
    if (problem && !current && !unopened) bringKept()
  }, [problem, current, unopened, bringKept])
  /** The photo whose settings the history holds. */
  const [settledOn, setSettledOn] = useState<ImageData>()
  const open = useCallback(
    (file: File) => {
      if (file.name.toLowerCase().endsWith(projectExtension)) openProject(file, restore)
      else openFile(file)
    },
    [openFile, openProject, restore],
  )

  /** Counts what was asked of the background picture: only a decode of the latest still counts. */
  const picked = useRef(0)
  useEffect(() => {
    // A picture still on its way was meant for the photo before.
    picked.current++
    dispatch({ type: 'photo', doc: arrived(arriving, image) })
    setSettledOn(image)
    setBrush(undefined)
    setView(fitted)
  }, [image])
  /** Whether the work of the visit before is still on its way. */
  const restoring = kept !== undefined && !current && !unopened
  // A picture that nothing in the history draws any more is let go; undo finds all that it may need.
  useEffect(() => {
    if (restoring) return
    const { past, present, future, before } = history
    keepPictures([...past, present, ...future, ...(before ? [before] : [])])
  }, [history])
  // The sample as it came is no work to keep.
  const untouched = introducing && actedOn !== image && !history.past.length
  const keptPictures = useMemo(() => picturesOf([settled], library), [settled, library])
  const state: State | undefined =
    current && settledOn === image && !untouched
      ? { name: current.name, photo: current.file, mask: foundMask(cutout.kept), cutout: cutout.on, doc: settled, pictures: keptPictures }
      : undefined
  const keeping = useKeeping(session, state, () => state && { ...state, doc: present, pictures: picturesOf([present], library) }, restoring, unopened)
  const [clearing, setClearing] = useState(false)
  const askToClear = useCallback(() => setClearing(true), [])
  /** Zooms about the middle of the stage; without a level the picture fits it again. */
  const canvasControls = useRef<CanvasControls>(null)
  const [canvasZoom, setCanvasZoom] = useState<number>()
  /** Of the canvas where it is shown, else of the picture on the stage. */
  const zoomTo = useCallback((level: number | undefined) => {
    if (canvasControls.current) return canvasControls.current.zoom(level)
    setView((now) => (level === undefined ? fitted : { ...now, zoom: level }))
  }, [])
  const shownZoom = flowing ? canvasZoom : zoom
  // What was brushed belongs to the mask it was brushed on, however the next one comes.
  const landed = useRef<CutResult>(undefined)
  useEffect(() => {
    const now = cutout.kept
    if (!now) return
    if (replaces(landed.current, now)) dispatch({ type: 'unbrush' })
    landed.current = now
  }, [cutout.kept])
  useEffect(() => {
    if (!result) setBrush(undefined)
  }, [result])

  useEffect(() => {
    // The other fonts, so that they are there when the connection no longer is.
    const idle = setTimeout(() => fonts.forEach((face) => void loadFont(face).catch(() => {})), 2000)
    return () => clearTimeout(idle)
  }, [])

  useEffect(
    () =>
      onNewVersion((use) =>
        toast('A new version is ready.', {
          id: 'version',
          description: 'Your work is kept when it reloads.',
          duration: Infinity,
          action: { label: 'Reload', onClick: use },
        }),
      ),
    [],
  )

  const browse = useCallback(() => input.current?.click(), [])

  /** Choosing in the gallery before a photo is open shows the choice on the first sample. */
  const ensurePhoto = useCallback(() => {
    if (!current && !opening) openSample(samples[0])
  }, [current, opening, openSample])

  const { source } = present
  const look = source.kind === 'look' ? everyLook.find((each) => each.id === source.id) : undefined
  const preset = source.kind === 'preset' ? presets.find((each) => each.id === source.id) : undefined
  const shown = source.opened
  // A saved merged picture is no one branch's look, which its source then holds.
  const origin = (look ?? preset)?.recipe
  const own = (origin && !isMerged(origin) && !isGraph(origin) ? origin : shown?.recipe) ?? present.recipe
  const { transparent } = cutout
  // Switched only when it is off, which leaves a chosen model and its mask alone.
  const off = !transparent && !cutout.on
  const resetCutout = useCallback(() => {
    act()
    if (off) setOn(true)
    dispatch({ type: 'erase', turnsCutoutOn: off })
  }, [act, off, setOn])
  const cutOut = useCallback(() => {
    act()
    setOn(true)
  }, [act, setOn])
  const resetAll = useCallback(() => {
    act()
    setBrush(undefined)
    picked.current++
    if (off) setOn(true)
    dispatch({ type: 'reset', recipe: own, turnsCutoutOn: off })
  }, [act, off, setOn, own])
  useEffect(() => {
    if (history.cutout) setOn(history.cutout.on)
  }, [history.cutout, setOn])

  // With layers, a look is chosen for one of them.
  const count = 1 + (present.recipe.layers?.length ?? 0)
  const layered = count > 1
  const edited = Math.min(layer, count - 1)
  const settings = useRef(present.recipe)
  useEffect(() => {
    settings.current = present.recipe
    latest.current = present
    if (!offer.current) return
    if (!offer.current.after) offer.current.after = present
    else if (offer.current.after !== present) {
      toast.dismiss(offerId)
      offer.current = undefined
    }
  }, [present])
  const chosenText = textAt !== undefined && textAt < textsOf(present.recipe).length ? textAt : undefined
  const pickText = useCallback(
    (index: number | undefined) => {
      setTextAt(index)
      if (index === undefined) return
      finishCrop()
      setBrush(undefined)
      setSection((now) => (now === 'layers' ? now : 'style'))
    },
    [finishCrop],
  )
  const editText = useCallback((index: number) => {
    setTextAt(index)
    setSection('style')
    setWriting((now) => now + 1)
  }, [])
  useEffect(() => {
    if (!writing) return
    // The settings are on screen a frame after their section is chosen.
    const frame = requestAnimationFrame(() => {
      const field = document.getElementById(contentField)
      if (!(field instanceof HTMLTextAreaElement)) return
      field.focus({ preventScroll: true })
      field.select()
      showInPanel(field)
    })
    return () => cancelAnimationFrame(frame)
  }, [writing])
  const addText = useCallback(() => {
    const texts = textsOf(settings.current)
    if (!image || texts.length >= maxTexts) return
    ensurePhoto()
    act()
    finishCrop()
    setBrush(undefined)
    setComparing(false)
    const { x } = sight.current
    let { y } = sight.current
    // Not right on top of another.
    while (texts.some((each) => Math.abs(each.x - x) < 0.02 && Math.abs(each.y - y) < 0.05)) y += 0.1
    const text = newText(x, y)
    dispatch({ type: 'edit', update: (now) => addedText(now, text) })
    editText(texts.length)
  }, [image, ensurePhoto, act, finishCrop, editText])
  const deleteText = useCallback(
    (index: number) => {
      act()
      setTextAt(undefined)
      dispatch({ type: 'edit', update: (now) => removedText(now, index) })
      offer.current = {}
      toast('Deleted text', { id: offerId, cancel: undefined, action: { label: 'Undo', onClick: () => travel('undo') } })
    },
    [act, travel],
  )
  const placeText = useCallback(
    (index: number, part: Partial<Text>, transient?: boolean) => change((now) => changedText(now, index, part), transient),
    [change],
  )
  const placeEffect = useCallback(
    (id: string, part: Params, transient?: boolean) =>
      change((now) => {
        const step = now.post.find((each) => each.id === id)
        const effect = registry.post.find((each) => each.id === id)!
        if (!step) return now
        const params = Object.entries(part).reduce((all, [key, value]) => withSetting(effect, all, key, value, transient), step.params)
        return withStep(now, { ...step, params })
      }, transient),
    [change],
  )
  /** The effect whose handles were asked for last, and whether all handles are hidden. */
  const [guides, setGuides] = useState<{ aimed?: string; hidden: boolean }>({ hidden: false })
  const placeable = present.recipe.post.filter((step) => hasGuides(registry.post.find(({ id }) => id === step.id)!))
  // Handles go with the settings of their effects.
  const guided = section === 'effects' && !guides.hidden ? (placeable.find(({ id }) => id === guides.aimed) ?? placeable[0]) : undefined
  const shownGuides = guided?.id
  const guideControl = useMemo<GuideControl>(
    () => ({
      shown: shownGuides,
      show: (aimed) => setGuides({ aimed, hidden: false }),
      aim: (aimed) => setGuides((now) => (now.aimed === aimed ? now : { ...now, aimed })),
      hide: () => setGuides((now) => ({ ...now, hidden: true })),
    }),
    [shownGuides],
  )
  const seeAt = useCallback((x: number, y: number) => void (sight.current = { x, y }), [])
  useEffect(() => {
    const press = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || typing(event.target)) return
      if (event.target instanceof Element && event.target.closest('[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]')) return
      // The graph sees to its own keys, and has no picture to place a text on.
      if (flowing) return
      if (event.key.toLowerCase() === 't') addText()
      // With the focus on a control the key is its own; a text's frame sees to its keys itself.
      else if ((event.key === 'Delete' || event.key === 'Backspace') && chosenText !== undefined && event.target === document.body) deleteText(chosenText)
      else if (event.key === 'Escape' && chosenText !== undefined && event.target === document.body) setTextAt(undefined)
      else return
      event.preventDefault()
    }
    addEventListener('keydown', press)
    return () => removeEventListener('keydown', press)
  }, [addText, deleteText, chosenText, flowing])

  const select = useCallback(
    ({ kind, id }: Source) => {
      const doc =
        kind === 'look'
          ? lookDoc(looks.find((each) => each.id === id)!)
          : presetDoc(presets.find((each) => each.id === id)!)
      if (!doc.canvas && refused()) return
      ensurePhoto()
      act()
      // A look that brings a motion plays it.
      if ((doc.canvas ? stylesIn(doc.canvas.graph) : [doc.recipe]).some((each) => moves(each)) && !reducedMotion()) clock.restart()
      // A merged look takes the place of the branches, layers and all.
      if (!layered || doc.canvas) return apply(doc, true)
      const whole = doc.recipe.layers !== undefined
      const update = (now: Recipe) => {
        const next = whole ? withStack(now, doc.recipe) : withLook(now, edited, doc.recipe)
        const lettered = doc.recipe.texts ? withTexts(next, doc.recipe.texts) : next
        return moves(doc.recipe) ? withLayeredMotionOf(lettered, doc.recipe) : keepingMotion(lettered, now)
      }
      // A look the layers have already makes no step, and an Undo would take back the one before.
      const changes = JSON.stringify(update(settings.current)) !== JSON.stringify(settings.current)
      dispatch({ type: 'edit', update })
      offer.current = {}
      const made = whole ? 'Changed the layers' : `Changed layer ${edited + 1}`
      toast(changes ? made : whole ? 'The layers have this look' : `Layer ${edited + 1} has this look`, {
        id: offerId,
        action: { label: 'Use whole look', onClick: () => apply(doc, true) },
        cancel: changes ? { label: 'Undo', onClick: () => travel('undo') } : undefined,
      })
    },
    [ensurePhoto, act, apply, refused, looks, presets, layered, edited, travel, clock],
  )
  /** The look the gallery marks: of layers, the one that the chosen layer is drawn as. */
  const marked = useMemo(() => {
    if (!layered) return present.source
    const drawn = JSON.stringify(looked(stackOf(present.recipe)[edited]!))
    return { kind: 'look' as const, id: looks.find((each) => JSON.stringify(looked(each.recipe)) === drawn)?.id ?? '' }
  }, [layered, edited, present.recipe, present.source, looks])

  /** The look each shuffled layer was made from, by what it draws, so that it is kept with the layer wherever it goes. */
  const shuffled = useRef(new Map<string, string>())
  const shuffleNow = useCallback(() => {
    if (refused()) return
    ensurePhoto()
    act()
    const [seed, pick] = crypto.getRandomValues(new Uint32Array(2))
    // Shuffling again varies the same look, not the last variation of it.
    let own = look
    if (layered) {
      const layer = stackOf(settings.current)[edited]!
      const from = marked.id || shuffled.current.get(JSON.stringify(looked(layer)))
      // A layer changed by hand since keeps to its style.
      own = looks.find((each) => each.id === from) ?? looks.find((each) => each.recipe.style.id === layer.style.id)
    }
    const base = own ?? looks[pick! % looks.length]!
    const next = shuffle(base, seed!, hasCutout)
    if (layered) {
      shuffled.current.set(JSON.stringify(looked(stackOf(withLook(settings.current, edited, next))[edited]!)), base.id)
      dispatch({ type: 'edit', update: (now) => withLook(now, edited, next) })
    } else dispatch({ type: 'apply', doc: { recipe: next, source: { kind: 'look', id: base.id } }, keepsMotion: true })
    announce(layered ? `Shuffled layer ${edited + 1}` : `Shuffled ${base.name}`)
  }, [ensurePhoto, act, refused, look, looks, hasCutout, layered, marked, edited])

  const startMotion = useCallback(() => {
    if (!reducedMotion()) clock.play()
  }, [clock])
  const chooseMotion = useCallback(
    (id: string | undefined) => {
      ensurePhoto()
      act()
      if (id === undefined) {
        clock.stop()
        dispatch({ type: 'edit', update: motionless })
        return
      }
      const doc = lookDoc(motions.find((each) => each.id === id)!)
      const replaces = (settings.current.layers?.length ?? 0) > 0
      dispatch({ type: 'apply', doc })
      if (!reducedMotion()) clock.restart()
      if (!replaces) return
      offer.current = {}
      toast('Replaced the layers', { id: offerId, cancel: undefined, action: { label: 'Undo', onClick: () => travel('undo') } })
    },
    [ensurePhoto, act, travel, clock],
  )
  /** What Studio draws: the merged picture where the selected branch goes into one. */
  const artwork = pictureOfDoc(present)
  const playable = moves(artwork)
  /** Said where a picture of the user's that a look takes is not here, which is then drawn without it. */
  const drawnWithout = (outputs: readonly (string | undefined)[]) => {
    const graph = canvasShown(present).canvas.graph
    const gone = outputs.some((output) => output !== undefined && picturesBehind(graph, output).some((name) => !Object.hasOwn(library, name) || unread.has(name)))
    return gone ? 'A picture of yours is missing here, so this is drawn without it.' : undefined
  }
  const artworkNote = present.canvas && drawnWithout([present.canvas.graph.output])
  const exportNote =
    present.canvas &&
    drawnWithout([exportOf ?? present.canvas.graph.output, ...(flowing ? present.canvas.graph.nodes.filter((node) => node.type === 'export').map((node) => node.id) : [])])
  // Nothing left to play: the picture is the still one again. Also on coming back from Flow, where
  // another node than the shown one may have been playing.
  useEffect(() => {
    if (!playable) clock.stop()
  }, [playable, flowing, clock])
  // Cropping and brushing hold the picture still.
  const spaced = playable && !cropping && !brush
  useEffect(() => {
    if (!spaced) return
    const press = (event: KeyboardEvent) => {
      if (event.key !== ' ' || event.repeat || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return
      // A focused field, button or node of Flow keeps the key for itself.
      const own = 'a, button, input, textarea, select, [contenteditable], [role="dialog"], [role="menu"], [role="listbox"], [role="slider"], [role="button"], [role="switch"], [role="radio"], [role="tab"], [role="checkbox"], [role="combobox"], .react-flow__node'
      if (event.target instanceof Element && event.target.closest(own)) return
      event.preventDefault()
      clock.toggle()
    }
    addEventListener('keydown', press)
    return () => removeEventListener('keydown', press)
  }, [spaced, clock])

  const keep = useCallback((next: Preset[]) => {
    setPresets(next)
    if (!storePresets(next)) toast.error('This browser could not keep the look.')
  }, [])

  const favorite = useCallback(
    (id: string) => {
      const next = favorites.includes(id) ? favorites.filter((each) => each !== id) : [...favorites, id]
      setFavorites(next)
      if (!storeFavorites(next)) toast.error('This browser could not keep the favorite.')
    },
    [favorites],
  )

  const name = (text: string) => {
    const saved = naming === 'new' ? { id: newId(), name: text, recipe: pictureOfDoc(settled) } : { ...naming!, name: text }
    const next = naming === 'new' ? [...presets, saved] : presets.map((each) => (each === naming ? saved : each))
    if (!storePresets(next)) return false
    setPresets(next)
    if (naming === 'new') {
      apply(presetDoc(saved))
      const pictured = stylesIn(saved.recipe).some((each) => each.backdrop === 'picture')
      const left = holdsPictures(saved.recipe) ? 'Your pictures are not part of it.' : pictured ? 'Your background picture is not part of it.' : undefined
      toast.success('Look saved', left ? { description: left } : undefined)
    }
    setNaming(undefined)
    return true
  }

  const remove = useCallback(
    (preset: Preset) => {
      const index = presets.indexOf(preset)
      keep(presets.filter((each) => each !== preset))
      const restore = () =>
        setPresets((now) => {
          const next = now.toSpliced(index, 0, preset)
          storePresets(next)
          return next
        })
      toast('Look deleted', { action: { label: 'Undo', onClick: restore } })
    },
    [presets, keep],
  )

  const saveProject = async () => {
    if (!current) return
    const { image } = current.photo
    // A picture that has just come back may still be decoding.
    const own = held && (decoding ? await decodePicture(held.file, held) : picture)
    const brushed = strokes && cutout.kept ? await paintOver(cutout.kept, strokes) : undefined
    const project = snapshot(current.name, cutout, brushed, frame, settled.recipe, turn, own, { ...savedNodes(settled), pictures: await decodedPictures(picturesOf([settled], library)) })
    download(await writeProject(image, project), `${baseName(current.name)}${projectExtension}`)
  }

  const openProjectFile = useCallback(() => projectInput.current?.click(), [])
  // The menu keeps one handler while the project it saves changes with every edit.
  const saving = useRef(saveProject)
  useEffect(() => void (saving.current = saveProject))
  const save = useCallback(async () => {
    finishCrop()
    try {
      await saving.current()
      toast.success('Project saved')
      announce('Project saved')
    } catch (error) {
      console.warn('The project could not be saved', error)
      toast.error(`The project could not be saved. ${error instanceof Error ? error.message : ''}`)
    }
  }, [])
  const copySettings = useCallback(async () => {
    finishCrop()
    try {
      const lacks = missingIn(settled)
      if (lacks) return void toast.error(lacks)
      await navigator.clipboard.writeText(JSON.stringify(pictureOfDoc(settled)))
      toast.success('Settings copied')
    } catch (error) {
      console.warn('The settings could not be copied', error)
      // The dialog shows the text, to be copied by hand.
      setShared(pictureOfDoc(settled))
    }
  }, [settled, finishCrop])
  const openImport = useCallback(() => setImporting(true), [])
  // Applying the settings keeps the crop; until then it stays open.
  const pasteSettings = useCallback(async () => {
    // A browser may keep the clipboard from the page, and it may hold something else.
    const read = await Promise.resolve()
      .then(() => navigator.clipboard.readText())
      .then(readLook, () => 'malformed' as const)
    if (read === 'malformed') return setImporting(true)
    if (apply(openedDoc('Pasted settings', read))) toast.success('Settings pasted')
  }, [apply])
  const openShortcuts = useCallback(() => setListing(true), [])

  const openSaving = useCallback(() => {
    finishCrop()
    const lacks = missingIn(settled)
    if (lacks) return void toast.error(lacks)
    setNaming('new')
  }, [settled, finishCrop])
  const closedByKey = useRef(false)
  const toggleLooks = useCallback(() => {
    closedByKey.current = false
    setLooksOpen((open) => !open)
  }, [])
  const closeLooks = useCallback((keyboard: boolean) => {
    closedByKey.current = keyboard
    setLooksOpen(false)
  }, [])
  const strength = useCallback(
    (value: number, transient?: boolean) => {
      act()
      dispatch({ type: 'strength', value, transient })
    },
    [act],
  )

  const pictureInput = useRef<HTMLInputElement>(null)
  const choosePicture = useCallback(() => pictureInput.current?.click(), [])
  const removePicture = useCallback(() => {
    picked.current++
    dispatch({ type: 'picture', picture: undefined })
  }, [])
  const backdrop = useMemo(() => ({ choose: choosePicture, remove: removePicture }), [choosePicture, removePicture])
  const takePicture = async (file: File) => {
    const mine = ++picked.current
    try {
      const pixels = await decodePicture(file)
      if (mine !== picked.current) return
      act()
      showPicture(pixels)
      dispatch({ type: 'picture', picture: pictureOf(pixels) })
    } catch (error) {
      if (mine !== picked.current) return
      console.warn('The background picture could not be opened', error)
      toast.error(error instanceof PictureError ? error.message : 'This picture could not be opened. Choose a PNG, JPEG or WebP.')
    }
  }
  // A look that was opened or chosen may want a picture, which it cannot bring. In Flow its node asks.
  const missing = !flowing && current !== undefined && stylesIn(artwork).some((look) => look.backdrop === 'picture') && !held
  useEffect(() => {
    if (!missing) return
    const asked = toast('This look uses a background picture of your own.', {
      action: { label: 'Choose picture', onClick: choosePicture },
    })
    return () => void toast.dismiss(asked)
  }, [missing, choosePicture])

  const stroke = useCallback((next: Stroke) => dispatch({ type: 'stroke', stroke: next }), [])
  const reframe = useCallback(
    (next: Frame | undefined, transient?: boolean) => {
      act()
      // While the crop is set on the stage, the whole photo is a choice of shape like the others.
      const taken = next ?? (cropping && size ? { aspect: 'original' as const, crop: whole(size) } : undefined)
      dispatch({ type: 'frame', frame: taken, transient })
    },
    [act, cropping, size],
  )
  /** The angle is being dragged. */
  const [angling, setAngling] = useState(false)
  useEffect(() => onDragsEnd(() => setAngling(false)), [])
  const reorient = useCallback(
    (next: Turned, transient?: boolean) => {
      if (transient) setAngling(true)
      act()
      dispatch({ type: 'turn', ...next, transient })
    },
    [act],
  )
  /** The whole photo, as it came. */
  const uncrop = useCallback(
    () => reorient({ turn: undefined, frame: cropping && image ? { aspect: 'original', crop: whole(image) } : undefined }),
    [reorient, cropping, image],
  )
  const startCrop = useCallback(() => {
    dispatch({ type: 'crop' })
    clock.pause()
    setBrush(undefined)
    setComparing(false)
    setSection('crop')
  }, [clock])
  const cancelCrop = useCallback(() => dispatch({ type: 'cancel' }), [])
  const draft = useMemo<Frame | undefined>(
    () => (cropping && size ? (frame ?? { aspect: 'free', crop: whole(size) }) : undefined),
    [cropping, frame, size],
  )
  const compare = useCallback(
    (on: boolean) => {
      finishCrop()
      setBrush(undefined)
      setComparing(on)
    },
    [finishCrop],
  )
  const refine = useCallback(() => {
    finishCrop()
    setComparing(false)
    clock.pause()
    setBrush((now) => (now ? undefined : { erase: true, size: 40 }))
  }, [finishCrop, clock])

  const changeMode = useCallback(
    (next: 'studio' | 'flow') => {
      finishCrop()
      setBrush(undefined)
      setComparing(false)
      setTextAt(undefined)
      setMode(next)
    },
    [finishCrop],
  )
  const exportNode = useCallback(
    (node: string) => {
      finishCrop()
      const missing = drawnAt(canvasShown(latest.current).canvas.graph, node).missing
      if (missing) return void toast.error(missing)
      clock.pause()
      setExportOf(node)
      setExporting(true)
    },
    [finishCrop, clock],
  )
  const changeCanvas = useCallback(
    (canvas: Canvas, transient: boolean) => {
      act()
      setLayer(0)
      setBehind(false)
      setTextAt(undefined)
      dispatch({ type: 'canvas', update: () => canvas, transient })
    },
    [act],
  )
  const { status } = cutout.run
  const startCutout = () => {
    act()
    if (cutout.on) cutout.retry()
    else setOn(true)
  }
  const cutoutDue = cutout.on && (status === 'running' || (status === 'idle' && !result))
  const uncut: Uncut | undefined =
    !current || transparent || mask ? undefined : cutoutDue ? { running: true } : cutout.on && status === 'idle' ? { running: false } : { running: false, start: startCutout }
  const canvasPresets = useMemo(() => presets.map((preset) => ({ kind: 'preset' as const, ...preset })), [presets])
  /** Shows a style in Studio. */
  const selectStyle = useCallback((id: string) => {
    dispatch({ type: 'canvas', update: (now) => ({ ...now, chosen: id }) })
    setLayer(0)
    setBehind(false)
    setTextAt(undefined)
  }, [])
  const bring = useCallback((recipe: Picturable) => {
    if (apply(openedDoc('Shared look', recipe))) announce('Shared look opened')
  }, [apply])

  // A shared look is taken from the address once, which then holds it no longer.
  useEffect(() => {
    // It is applied to the kept photo, which would otherwise replace it.
    if (restoring) return
    const follow = () => {
      const read = readLink(location.hash)
      if (read === undefined) return
      window.history.replaceState(null, '', location.pathname + location.search)
      if (read === 'malformed') {
        toast.error('This share link could not be read. It may be incomplete.', { id: 'link' })
        return
      }
      bring(read)
    }
    follow()
    addEventListener('hashchange', follow)
    return () => removeEventListener('hashchange', follow)
  }, [bring, restoring])
  const share = useCallback(() => {
    finishCrop()
    const lacks = missingIn(settled)
    if (lacks) return void toast.error(lacks)
    setShared(pictureOfDoc(settled))
  }, [settled, finishCrop])
  const closeShare = useCallback(() => setShared(undefined), [])

  useEffect(() => {
    if (!brush) return
    const close = (event: KeyboardEvent) => event.key === 'Escape' && setBrush(undefined)
    addEventListener('keydown', close)
    return () => removeEventListener('keydown', close)
  }, [brush])

  useEffect(() => {
    if (!cropping) return
    const press = (event: KeyboardEvent) => {
      // Enter on a button or in a field, and keys in an open list, menu or dialog, mean something of their own.
      if (event.defaultPrevented) return
      if (event.target instanceof Element && event.target.closest('[role="dialog"], [role="menu"], [role="listbox"]')) return
      if (event.key === 'Escape') cancelCrop()
      else if (event.key === 'Enter' && !(event.target instanceof Element && event.target.closest('button, input, [role="combobox"]'))) finishCrop()
    }
    addEventListener('keydown', press)
    return () => removeEventListener('keydown', press)
  }, [cropping, cancelCrop, finishCrop])

  // The photo shows while the key is held, and not after the window has lost it.
  useEffect(() => {
    const press = (event: KeyboardEvent) => event.key === '\\' && !typing(event.target) && setHolding(true)
    const release = (event: KeyboardEvent) => event.key === '\\' && setHolding(false)
    const drop = () => setHolding(false)
    addEventListener('keydown', press)
    addEventListener('keyup', release)
    addEventListener('blur', drop)
    return () => {
      removeEventListener('keydown', press)
      removeEventListener('keyup', release)
      removeEventListener('blur', drop)
    }
  }, [])

  // Closed from inside, the looks leave the focus with the button that opens them.
  const looksPanel = useRef<HTMLElement>(null)
  const wasOpen = useRef(false)
  useEffect(() => {
    if (wasOpen.current && !looksOpen && (document.activeElement === document.body || looksPanel.current!.contains(document.activeElement))) {
      const toggle = document.querySelector<HTMLElement>('[data-looks-toggle]')
      if (toggle) moveFocus(toggle, closedByKey.current)
    }
    wasOpen.current = looksOpen
  }, [looksOpen])

  useEffect(() => {
    if (!looksOpen) return
    const close = (event: KeyboardEvent) => event.key === 'Escape' && closeLooks(true)
    addEventListener('keydown', close)
    return () => removeEventListener('keydown', close)
  }, [looksOpen, closeLooks])

  useEffect(() => {
    const press = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || typing(event.target)) return
      const key = event.key.toLowerCase()
      if ((key === '+' || key === '=') && shownZoom) zoomTo(stepped(shownZoom, 1))
      else if (key === '-' && shownZoom) zoomTo(stepped(shownZoom, -1))
      else if (key === '0') zoomTo(undefined)
      else if (key === 'z') travel(event.shiftKey ? 'redo' : 'undo')
      else if (key === 'e' && openExport) openExport()
      else return
      event.preventDefault()
    }
    const paste = (event: ClipboardEvent) => {
      const file = [...(event.clipboardData?.files ?? [])].find((each) => each.type.startsWith('image/'))
      if (!file) return
      event.preventDefault()
      openFile(file)
    }
    addEventListener('keydown', press)
    addEventListener('paste', paste)
    return () => {
      removeEventListener('keydown', press)
      removeEventListener('paste', paste)
    }
  }, [openFile, travel, openExport, shownZoom, zoomTo])

  const drag = {
    onDragEnter: (event: DragEvent) => {
      if (!carriesFiles(event)) return
      event.preventDefault()
      depth.current++
      setDragging(true)
    },
    onDragOver: (event: DragEvent) => {
      if (carriesFiles(event)) event.preventDefault()
    },
    onDragLeave: (event: DragEvent) => {
      if (carriesFiles(event) && --depth.current <= 0) setDragging(false)
    },
    onDrop: (event: DragEvent) => {
      if (!carriesFiles(event)) return
      event.preventDefault()
      depth.current = 0
      setDragging(false)
      const file = event.dataTransfer.files[0]
      if (file) open(file)
    },
  }

  // The faces that are known stay usable while a turned photo is looked at again.
  const sought = !current || current.seeking || (looking && !current.photo.faces?.length)
  const faces = sought ? undefined : (current.photo.faces?.length ?? 0)
  // Thumbnails wait for the faces, so that they are drawn once. They show the model's cutout,
  // not what is brushed over it, which would draw them all again at every stroke.
  const pictured = current ?? sample
  const shownMask = current ? (result?.empty ? undefined : result?.mask) : cutout.on ? sample?.ready : undefined
  const cut = !pictured || pictured.seeking ? undefined : shownMask ? cutCopy(pictured.small, shownMask) : pictured.small
  // The person's brightness, from the small copy, which is where the artwork's colors come from.
  const subject = useMemo(() => cut && meanLuminance(cut.image, cut.mask?.data), [cut])
  // A picture of the artwork's shape covers it also when it is shown whole.
  const drawnShape = photo && (photo.crop ?? turnedSize(photo.image, drawnTurn))
  const bands = held && drawnShape && Math.abs((held.shape * drawnShape.height) / drawnShape.width - 1) > 0.005
  const tones = { subject, picture: held?.tone, bands }
  // The looks are shown on the photo as it is turned.
  const small = cut && upright(cut, current ? drawnTurn : undefined)

  const cutoutStatus = (
    <CutoutStatus
      run={cutout.run}
      empty={result?.empty === true && !strokes}
      onCancel={cutout.cancel}
      onRetry={() => {
        act()
        cutout.retry()
      }}
    />
  )

  return (
    <TooltipProvider delay={500}>
      <div className="flex h-dvh flex-col overflow-hidden" {...drag}>
        <a href={flowing ? '#flow' : '#settings'} className="sr-only z-50 rounded-md bg-primary px-3 py-2 text-primary-foreground focus:not-sr-only focus:absolute focus:top-2 focus:left-2">
          {flowing ? 'Skip to the graph' : 'Skip to settings'}
        </a>
        <TopBar
          canUndo={history.past.length > 0 || history.before !== undefined}
          canRedo={history.future.length > 0}
          theme={theme}
          zoom={current && !cropping ? shownZoom : undefined}
          mode={mode}
          onMode={changeMode}
          onZoom={zoomTo}
          onUndo={undo}
          onRedo={redo}
          onTheme={toggle}
          onShare={share}
          comparing={current && !flowing ? comparing : undefined}
          onCompare={compare}
          cropping={current && !flowing ? cropping : undefined}
          onCrop={cropping ? finishCrop : startCrop}
          onText={image && !flowing && textsOf(present.recipe).length < maxTexts ? addText : undefined}
          onOpenProject={openProjectFile}
          onSaveProject={current && save}
          onImportLook={openImport}
          onCopySettings={copySettings}
          onPasteSettings={pasteSettings}
          onResetAll={current && resetAll}
          resetStyle={sides.length > 1 ? namesOf(present.canvas!.graph).get(side!) : undefined}
          onShortcuts={openShortcuts}
          onClearKept={askToClear}
        />
        <KeptNotice trouble={keeping.trouble} readable={keeping.readable} onTakeOver={keeping.takeOver} onRemove={keeping.remove} onSaveProject={current && save} />
        <ClearDialog open={clearing} elsewhere={keeping.elsewhere} onClose={() => setClearing(false)} onClear={keeping.clear} />
        <input
          ref={pictureInput}
          type="file"
          accept={acceptedTypes.join()}
          className="hidden"
          aria-label="Background picture"
          onChange={(event) => {
            const file = event.target.files?.[0]
            event.target.value = ''
            if (file) void takePicture(file)
          }}
        />
        <input
          ref={projectInput}
          type="file"
          accept={projectExtension}
          aria-label="Project file"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0]
            if (file) open(file)
            event.target.value = ''
          }}
        />
        <input
          ref={input}
          type="file"
          accept={[...acceptedTypes, projectExtension].join(',')}
          aria-label="Photo file"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0]
            if (file) open(file)
            event.target.value = ''
          }}
        />
        <div className="editor-grid min-h-0 flex-1">
          <nav
            hidden={flowing}
            ref={looksPanel}
            aria-label="Looks"
            data-open={looksOpen || undefined}
            inert={shortLooks && !looksOpen}
            className="looks-panel min-h-0 min-w-0 border-r border-r-transparent short:border-r-border [grid-area:looks] narrow:border-t narrow:border-r-0"
          >
            <Looks
              photo={small}
              looks={looks}
              saved={presets}
              favorites={favorites}
              source={marked}
              onSelect={select}
              onPick={closeLooks}
              onFavorite={favorite}
              onRename={setNaming}
              onDelete={remove}
            />
          </nav>
          <main id="flow" tabIndex={-1} className="relative min-h-0 min-w-0 bg-canvas [grid-area:stage]" style={flowing ? { gridArea: '1 / 1 / -1 / -1' } : undefined}>
            {flowing ? (
              <>
              <CanvasLoader
                onLeave={() => changeMode('studio')}
                canvas={canvasShown(present).canvas}
                revision={present}
                photo={photo}
                pictures={pictures}
                unopened={unread}
                opening={undecoded}
                clock={clock}
                theme={theme}
                presets={canvasPresets}
                favorites={favorites}
                sampled={small}
                uncut={uncut}
                disabled={!current}
                onChange={changeCanvas}
                onAddPicture={addPicture}
                backdrop={backdrop}
                onExport={exportNode}
                onExportShown={openExport}
                onOpenPhoto={browse}
                onUndo={undo}
                onZoom={setCanvasZoom}
                controls={canvasControls}
              />
              {photo && cutoutStatus}
              {photo && dragging && <DropOverlay />}
              </>
            ) : (
              <Stage
                photo={photo}
                introducing={introducing}
                onDismissIntro={dismissIntro}
                name={current?.name}
                brush={brush}
                onBrush={setBrush}
                onStroke={stroke}
                strokes={strokes}
                unpainted={unpainted}
                view={view}
                onView={setView}
                onZoom={setZoom}
                status={cutoutStatus}
                recipe={present.recipe}
                artwork={artwork}
                lacking={lacking}
                note={artworkNote}
                clock={clock}
                opening={opening}
                problem={problem}
                dragging={dragging}
                waiting={waiting}
                looksOpen={looksOpen}
                onLooks={toggleLooks}
                onOpen={browse}
                onSample={openSample}
                onShuffle={shuffleNow}
                onSave={openSaving}
                onExport={openExport}
                comparing={comparing}
                holding={holding}
                turn={turn}
                angling={angling}
                cropping={draft}
                onCrop={reframe}
                onCropDone={finishCrop}
                onCropCancel={cancelCrop}
                onStyleError={setStyleError}
                chosenText={chosenText}
                onSight={seeAt}
                onPick={pickText}
                onPlace={placeText}
                onCommit={commit}
                onDelete={deleteText}
                onEdit={editText}
                guided={guided}
                onGuide={placeEffect}
                onCancel={cancel}
              />
            )}
          </main>
          {!flowing && (
            <aside id="settings" aria-label="Settings" tabIndex={-1} className="relative min-h-0 min-w-0 border-l bg-background [grid-area:settings] narrow:border-t narrow:border-l-0">
              <div className="flex h-full min-h-0 flex-col">
              {sides.length > 1 ? (
                <SidePicker graph={present.canvas!.graph} sides={sides} selected={side} onSelect={selectStyle} />
              ) : (
                free && (
                  <p role="note" className="border-b px-4 py-3 text-xs text-muted-foreground">
                    The canvas holds more than Studio shows. The picture is drawn as the canvas has it, and{' '}
                    {styled ? `these settings belong to its ${styleById(present.recipe.style.id).label} style node.` : 'it has no style node to set here.'}
                  </p>
                )
              )}
              <div className="relative min-h-0 flex-1">
              <HistogramPhoto value={photo}>
              <PadPhoto value={current?.small}>
              <CancelChange value={cancel}>
                <GuideContext value={guideControl}>
                <Inspector
                  section={section}
                  onSection={setSection}
                  name={(look ?? preset ?? shown)?.name ?? 'Custom look'}
                  own={own}
                  strength={present.strength?.value ?? 100}
                  onStrength={strength}
                  source={source.id}
                  onMotion={chooseMotion}
                  onStarted={startMotion}
                  photo={small}
                  layer={layer}
                  onLayer={setLayer}
                  behind={behind}
                  onBehind={setBehind}
                  chosenText={chosenText}
                  shape={drawnShape ? drawnShape.width / drawnShape.height : 1}
                  onText={pickText}
                  onAddText={addText}
                  onDeleteText={deleteText}
                  onCutOut={off ? cutOut : undefined}
                  recipe={present.recipe}
                  bypassed={present.bypassed}
                  cutout={hasCutout}
                  masked={mask !== undefined}
                  disabled={!current || !styled}
                  faces={faces}
                  styleError={styleError && styleById(stackOf(present.recipe)[styleError.layer]?.style.id ?? '')?.characters ? styleError : undefined}
                  look={layered ? looks.find((each) => each.id === marked.id)?.recipe : undefined}
                  picture={{ chosen: held !== undefined, onChoose: choosePicture, onRemove: removePicture }}
                  tones={tones}
                  change={change}
                  commit={commit}
                  onUncrop={frame || turn ? uncrop : undefined}
                  onResetCutout={off || strokes?.length ? resetCutout : undefined}
                  cutoutSettings={
                    <CutoutSettings
                      cutout={cutout}
                      onAct={act}
                      added={added}
                      local={local}
                      image={image}
                      opening={current?.opening}
                      refining={brush !== undefined}
                      onRefine={refine}
                      onModelAdded={reload}
                    />
                  }
                  cropSettings={
                    <FrameSettings
                      image={image}
                      mask={mask}
                      painting={painting}
                      cutout={hasCutout}
                      faces={sought ? undefined : (current.photo.faces ?? [])}
                      turn={turn}
                      frame={draft ?? frame}
                      onChange={reframe}
                      onTurn={reorient}
                      onCommit={commit}
                    />
                  }
                />
                </GuideContext>
              </CancelChange>
              </PadPhoto>
              </HistogramPhoto>
              </div>
              </div>
            </aside>
          )}
        </div>
        <p role="status" className="sr-only">
          {message}
        </p>
      </div>
      <SavePreset
        open={naming !== undefined}
        title={naming === 'new' ? 'Save look' : 'Rename look'}
        suggestion={
          naming === 'new' || !naming ? `${styleById(settled.recipe.style.id).label} look ${presets.length + 1}` : naming.name
        }
        onClose={() => setNaming(undefined)}
        onSave={name}
      />
      <ExportDialog
        open={exporting}
        photo={photo}
        opening={current?.opening}
        pending={pending}
        cutting={cutting}
        name={current?.name}
        recipe={exportOf === undefined ? artwork : (drawnAt(canvasShown(present).canvas.graph, exportOf).picture ?? artwork)}
        branches={flowing ? exportsOf(canvasShown(present).canvas.graph) : undefined}
        note={exportNote}
        phaseOf={(recipe) => shownPhase(recipe, clock.time())}
        onClose={closeExport}
        announce={announce}
      />
      <ShareDialog recipe={shared} onImport={bring} onClose={closeShare} announce={announce} />
      <ImportDialog open={importing} onImport={bring} onClose={() => setImporting(false)} />
      <ShortcutsDialog open={listing} onClose={() => setListing(false)} />
      <Toaster theme={theme} position="top-center" offset={{ top: 60 }} mobileOffset={{ top: 60 }} />
    </TooltipProvider>
  )
}
