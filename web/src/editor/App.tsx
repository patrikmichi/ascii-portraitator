import { useCallback, useEffect, useReducer, useRef, useState, type DragEvent } from 'react'
import { toast } from 'sonner'
import { Toaster } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { useTheme } from '@/lib/theme'
import { fonts, loadFont, type Recipe } from '../engine'
import { shuffle } from '../looks'
import { initialDoc, lookDoc, looksFor, styleById } from './catalog'
import { committed, reduce, start, type Source } from './history'
import { Inspector } from './inspector/Inspector'
import { Looks } from './Looks'
import { acceptedTypes } from './photo'
import { loadFavorites, loadPresets, storeFavorites, storePresets, type Preset } from './presets'
import { SavePreset } from './SavePreset'
import { samples } from './samples'
import { Stage } from './Stage'
import { TopBar } from './TopBar'
import { usePhotos } from './usePhotos'

const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8)

/** Whether a key press belongs to text being typed, which has an undo of its own. */
const typing = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || target.matches('textarea, input:not([type="range"], [type="checkbox"], [type="radio"])'))

const carriesFiles = (event: DragEvent) => event.dataTransfer.types.includes('Files')

export function App() {
  const { theme, toggle } = useTheme()
  const [message, announce] = useState('')
  const { current, sample, opening, problem, openFile, openSample } = usePhotos(announce)
  const [history, dispatch] = useReducer(reduce, initialDoc, start)
  const [presets, setPresets] = useState(loadPresets)
  const [favorites, setFavorites] = useState(loadFavorites)
  const [looksOpen, setLooksOpen] = useState(false)
  /** The name dialog: for the look in use, or for a saved one. */
  const [naming, setNaming] = useState<'new' | Preset>()
  const [dragging, setDragging] = useState(false)
  const [styleError, setStyleError] = useState<string>()
  const depth = useRef(0)
  const input = useRef<HTMLInputElement>(null)

  const { present } = history
  const settled = committed(history)
  const cutout = current?.cutout ?? false
  const looks = looksFor(cutout)

  useEffect(() => {
    // The other fonts, so that they are there when the connection no longer is.
    const idle = setTimeout(() => fonts.forEach((face) => void loadFont(face).catch(() => {})), 2000)
    return () => clearTimeout(idle)
  }, [])

  const change = useCallback(
    (update: (recipe: Recipe) => Recipe, transient?: boolean) => dispatch({ type: 'edit', update, transient }),
    [],
  )
  const commit = useCallback(() => dispatch({ type: 'commit' }), [])
  const undo = useCallback(() => dispatch({ type: 'undo' }), [])
  const redo = useCallback(() => dispatch({ type: 'redo' }), [])
  const browse = useCallback(() => input.current?.click(), [])

  /** Choosing in the gallery before a photo is open shows the choice on the first sample. */
  const ensurePhoto = useCallback(() => {
    if (!current && !opening) openSample(samples[0])
  }, [current, opening, openSample])

  const { source } = present
  const look = source.kind === 'look' ? looks.find((each) => each.id === source.id) : undefined
  const preset = source.kind === 'preset' ? presets.find((each) => each.id === source.id) : undefined
  const own = (look ?? preset)?.recipe ?? present.recipe

  const select = useCallback(
    ({ kind, id }: Source) => {
      ensurePhoto()
      setLooksOpen(false)
      if (kind === 'look') {
        dispatch({ type: 'apply', doc: lookDoc(looks.find((each) => each.id === id)!) })
      } else {
        dispatch({ type: 'apply', doc: { recipe: presets.find((each) => each.id === id)!.recipe, source: { kind, id } } })
      }
    },
    [ensurePhoto, looks, presets],
  )

  const shuffleNow = useCallback(() => {
    ensurePhoto()
    const [seed, pick] = crypto.getRandomValues(new Uint32Array(2))
    // Shuffling again varies the same look, not the last variation of it.
    const base = look ?? looks[pick! % looks.length]!
    dispatch({ type: 'apply', doc: { recipe: shuffle(base, seed!, cutout), source: { kind: 'look', id: base.id } } })
    announce(`Shuffled ${base.name}`)
  }, [ensurePhoto, look, looks, cutout])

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
    const saved = naming === 'new' ? { id: newId(), name: text, recipe: settled.recipe } : { ...naming!, name: text }
    const next = naming === 'new' ? [...presets, saved] : presets.map((each) => (each === naming ? saved : each))
    if (!storePresets(next)) return false
    setPresets(next)
    if (naming === 'new') {
      dispatch({ type: 'apply', doc: { recipe: saved.recipe, source: { kind: 'preset', id: saved.id } } })
      toast.success('Look saved to Favorites')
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

  const openSaving = useCallback(() => setNaming('new'), [])
  const toggleLooks = useCallback(() => setLooksOpen((open) => !open), [])
  const strength = useCallback(
    (value: number, transient?: boolean) => dispatch({ type: 'strength', value, transient }),
    [],
  )

  useEffect(() => {
    if (!looksOpen) return
    const close = (event: KeyboardEvent) => event.key === 'Escape' && setLooksOpen(false)
    addEventListener('keydown', close)
    return () => removeEventListener('keydown', close)
  }, [looksOpen])

  useEffect(() => {
    const press = (event: KeyboardEvent) => {
      const undoKey = (event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'z'
      if (!undoKey || typing(event.target)) return
      event.preventDefault()
      dispatch({ type: event.shiftKey ? 'redo' : 'undo' })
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
  }, [openFile])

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
      if (file) openFile(file)
    },
  }

  const faces = current && !current.seeking ? (current.photo.faces?.length ?? 0) : undefined
  // Thumbnails wait for the faces, so that they are drawn once.
  const pictured = current ?? sample
  const small = pictured && !pictured.seeking ? pictured.small : undefined

  return (
    <TooltipProvider delay={400}>
      <div className="flex h-dvh flex-col overflow-hidden" {...drag}>
        <a href="#settings" className="sr-only z-50 rounded-md bg-primary px-3 py-2 text-primary-foreground focus:not-sr-only focus:absolute focus:top-2 focus:left-2">
          Skip to settings
        </a>
        <TopBar
          canUndo={history.past.length > 0 || history.before !== undefined}
          canRedo={history.future.length > 0}
          theme={theme}
          onUndo={undo}
          onRedo={redo}
          onTheme={toggle}
        />
        <input
          ref={input}
          type="file"
          accept={acceptedTypes.join(',')}
          aria-label="Photo file"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0]
            if (file) openFile(file)
            event.target.value = ''
          }}
        />
        <div className="editor-grid min-h-0 flex-1">
          <nav aria-label="Looks" data-open={looksOpen || undefined} className="looks-panel min-h-0 min-w-0 border-r [grid-area:looks] narrow:border-t narrow:border-r-0">
            <Looks
              photo={small}
              looks={looks}
              saved={presets}
              favorites={favorites}
              source={present.source}
              onSelect={select}
              onFavorite={favorite}
              onRename={setNaming}
              onDelete={remove}
            />
          </nav>
          <main className="min-h-0 min-w-0 bg-canvas [grid-area:stage]">
            <Stage
              photo={current?.photo}
              name={current?.name}
              recipe={present.recipe}
              opening={opening}
              problem={problem}
              dragging={dragging}
              looksOpen={looksOpen}
              onLooks={toggleLooks}
              onOpen={browse}
              onSample={openSample}
              onShuffle={shuffleNow}
              onStyleError={setStyleError}
            />
          </main>
          <aside id="settings" aria-label="Settings" tabIndex={-1} className="min-h-0 min-w-0 border-l [grid-area:settings] narrow:border-t narrow:border-l-0">
            <Inspector
              name={(look ?? preset)?.name ?? 'Custom look'}
              own={own}
              strength={present.strength?.value ?? 100}
              onStrength={strength}
              recipe={present.recipe}
              cutout={cutout}
              disabled={!current}
              faces={faces}
              styleError={styleById(present.recipe.style.id).characters ? styleError : undefined}
              change={change}
              commit={commit}
              onSave={openSaving}
            />
          </aside>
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
      <Toaster theme={theme} position="top-center" />
    </TooltipProvider>
  )
}
