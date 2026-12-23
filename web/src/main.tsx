import { StrictMode, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { effects, parseRecipe, registry, styleGroups } from './effects'
import { backdrops, colorModes, createRenderer, fonts, palettes, RecipeError, scopes, type Mask, type Param, type Params, type ParamValue, type Photo, type Recipe } from './engine'
import { renderPng } from './export'
import { modnetProvider } from './masking'
import { detectFaces } from './portrait'
import './preview.css'

const portraits = ['grey-studio', 'curls', 'dark-on-dark', 'fair', 'loose-hair', 'overcast', 'studio-suit', 'white-beard', 'crew', 'doorway']
const renderer = createRenderer(registry)
const start = parseRecipe({ version: 1, style: { id: 'ascii' } })
const titled = (id: string) => id.charAt(0).toUpperCase() + id.slice(1).replaceAll('-', ' ')
const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

async function decode(blob: Blob): Promise<ImageData> {
  const bitmap = await createImageBitmap(blob)
  const scale = Math.min(1, 2048 / Math.max(bitmap.width, bitmap.height))
  const canvas = new OffscreenCanvas(Math.round(bitmap.width * scale), Math.round(bitmap.height * scale))
  const context = canvas.getContext('2d')!
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  return context.getImageData(0, 0, canvas.width, canvas.height)
}

function Select({ label, value, options, onChange }: { label: string; value: string; options: readonly (readonly [string, string])[]; onChange(value: string): void }) {
  return (
    <label>
      <span>{label}</span>
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        {options.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select>
    </label>
  )
}

function Range({ label, value, min, max, step, onChange }: { label: string; value: number; min: number; max: number; step: number; onChange(value: number): void }) {
  return (
    <label>
      <span>{label} <output>{Number(value.toFixed(3))}</output></span>
      <input type="range" {...{ min, max, step, value }} onChange={(event) => onChange(event.target.valueAsNumber)} />
    </label>
  )
}

function Setting({ param, value, onChange }: { param: Param; value: ParamValue; onChange(value: ParamValue): void }) {
  if (param.type === 'number') {
    const step = param.step ?? (param.integer ? 1 : (param.max - param.min) / 100)
    return <Range label={param.label} value={value as number} min={param.min} max={param.max} step={step} onChange={onChange} />
  }
  if (param.type === 'choice') {
    return <Select label={param.label} value={value as string} options={param.options.map((each) => [each.value, each.label])} onChange={onChange} />
  }
  if (param.type === 'boolean') {
    return <label className="check"><input type="checkbox" checked={value as boolean} onChange={(event) => onChange(event.target.checked)} />{param.label}</label>
  }
  return (
    <label>
      <span>{param.label}</span>
      <input type={param.type} value={value as string} onChange={(event) => onChange(event.target.value)} />
    </label>
  )
}

const Settings = ({ schema, params, onChange }: { schema: readonly Param[]; params: Params; onChange(params: Params): void }) =>
  schema.map((param) => <Setting key={param.id} param={param} value={params[param.id]!} onChange={(value) => onChange({ ...params, [param.id]: value })} />)

function App() {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [source, setSource] = useState<{ name: string; blob?: Blob }>({ name: portraits[0]! })
  const [photo, setPhoto] = useState<Photo & { image: ImageData }>()
  const [mask, setMask] = useState<Mask>()
  const [recipe, setRecipe] = useState<Recipe>(start)
  const [status, setStatus] = useState('')
  const [problem, setProblem] = useState('')
  const style = registry.styles.find((each) => each.id === recipe.style.id)!
  const change = (part: Partial<Recipe>) => setRecipe((now) => ({ ...now, ...part }))
  const current = photo && { ...photo, mask }

  useEffect(() => {
    const abort = new AbortController()
    const load = async () => {
      setStatus('Loading photo…')
      setProblem('')
      const blob = source.blob ?? (await (await fetch(`/tests/portraits/${source.name}.jpg`)).blob())
      const image = await decode(blob)
      if (abort.signal.aborted) return
      setMask(undefined)
      setPhoto({ image })
      const faces = await detectFaces(image, abort.signal)
      if (!abort.signal.aborted) setPhoto({ image, faces })
    }
    load().catch((error) => abort.signal.aborted || setProblem(message(error)))
    return () => abort.abort()
  }, [source])

  useEffect(() => {
    if (!photo) return
    let stale = false
    // Waiting a moment skips the steps in between while a slider moves.
    const timer = setTimeout(async () => {
      try {
        const began = performance.now()
        const { image } = await renderer.render({ ...photo, mask }, recipe, { size: 1400 })
        if (stale || !canvas.current) return
        canvas.current.width = image.width
        canvas.current.height = image.height
        canvas.current.getContext('2d')!.putImageData(image, 0, 0)
        setProblem('')
        setStatus(`${image.width} × ${image.height}, ${Math.round(performance.now() - began)} ms, ${photo.faces?.length ?? 0} faces`)
      } catch (error) {
        if (!stale) setProblem(error instanceof RecipeError ? `Setting ${error.message}` : message(error))
      }
    }, 40)
    return () => {
      stale = true
      clearTimeout(timer)
    }
  }, [photo, mask, recipe])

  async function cutOut() {
    if (!photo) return
    const { image } = photo
    setStatus('Cutting out the person…')
    try {
      const found = await modnetProvider().mask(image, new AbortController().signal)
      setPhoto((now) => {
        if (now?.image === image) setMask(found)
        return now
      })
    } catch (error) {
      setProblem(message(error))
    }
  }

  async function save() {
    if (!current) return
    try {
      const { blob } = await renderPng(renderer, current, recipe, { size: '4k' })
      const link = document.createElement('a')
      link.href = URL.createObjectURL(blob)
      link.download = `${source.name}-${recipe.style.id}.png`
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 10_000)
    } catch (error) {
      setProblem(message(error))
    }
  }

  const { color } = recipe
  const palette = Object.entries(palettes).find(([, each]) => each.background === color.background && each.ink === color.ink)?.[0] ?? ''
  return (
    <main>
      <aside>
        <h1>ASCII Portraitator</h1>
        <p>Engine preview, not the final editor</p>
        <section>
          <h2>Photo</h2>
          <Select label="Portrait" value={source.blob ? '' : source.name} options={[...(source.blob ? [['', source.name] as const] : []), ...portraits.map((id) => [id, titled(id)] as const)]} onChange={(name) => name && setSource({ name })} />
          <label><span>Your own photo, which stays in this browser</span><input type="file" accept="image/*" onChange={(event) => { const file = event.target.files?.[0]; if (file) setSource({ name: file.name.replace(/\.[^.]+$/, ''), blob: file }) }} /></label>
          {mask ? <button onClick={() => setMask(undefined)}>Remove cutout</button> : <button disabled={!photo} onClick={cutOut}>Cut out the person</button>}
        </section>
        <section>
          <h2>Style</h2>
          <label>
            <span>Style</span>
            <select value={style.id} onChange={(event) => change({ style: parseRecipe({ version: 1, style: { id: event.target.value } }).style })}>
              {styleGroups.map((group) => (
                <optgroup key={group.id} label={group.label}>
                  {group.styles.map((id) => <option key={id} value={id}>{registry.styles.find((each) => each.id === id)!.label}</option>)}
                </optgroup>
              ))}
            </select>
          </label>
          <Settings schema={style.params} params={recipe.style.params} onChange={(params) => change({ style: { id: style.id, params } })} />
          {style.characters && <Select label="Font" value={recipe.font} options={fonts.map(({ id, label }) => [id, label])} onChange={(font) => change({ font: font as Recipe['font'] })} />}
          <Range label="Face detail" value={recipe.faceDetail} min={0} max={1} step={0.05} onChange={(faceDetail) => change({ faceDetail })} />
        </section>
        <section>
          <h2>Color</h2>
          <Select label="Colors" value={color.mode} options={colorModes.map((id) => [id, titled(id)])} onChange={(mode) => change({ color: parseRecipe({ version: 1, style: { id: 'ascii' }, color: { mode } }).color })} />
          <Select label="Palette" value={palette} options={[['', 'Custom'], ...Object.entries(palettes).map(([id, { label }]) => [id, label] as const)]} onChange={(id) => { const chosen = palettes[id as keyof typeof palettes]; if (chosen) change({ color: parseRecipe({ version: 1, style: { id: 'ascii' }, color: { mode: color.mode, background: chosen.background, ink: chosen.ink, ...('accent' in chosen && { accent: chosen.accent }) } }).color }) }} />
          <label><span>Background</span><input type="color" value={color.background} onChange={(event) => change({ color: { ...color, background: event.target.value } })} /></label>
          <label><span>Ink</span><input type="color" value={color.ink} onChange={(event) => change({ color: { ...color, ink: event.target.value } })} /></label>
          <Select label="Backdrop" value={recipe.backdrop} options={backdrops.map((id) => [id, titled(id)])} onChange={(backdrop) => change({ backdrop: backdrop as Recipe['backdrop'] })} />
        </section>
        <details>
          <summary>Adjust photo</summary>
          <Settings schema={registry.adjustments.flatMap((each) => each.params)} params={recipe.adjust} onChange={(adjust) => change({ adjust })} />
        </details>
        <details open>
          <summary>Effects</summary>
          {effects.filter((each) => each.kind === 'post').map((effect) => {
            const step = recipe.post.find((each) => each.id === effect.id)
            const others = recipe.post.filter((each) => each !== step)
            const update = (next: object) => change({ post: parseRecipe({ ...recipe, post: [...others, { ...step!, ...next }] }).post })
            return (
              <div key={effect.id}>
                <label className="check"><input type="checkbox" checked={!!step} onChange={(event) => change({ post: event.target.checked ? parseRecipe({ ...recipe, post: [...others, { id: effect.id }] }).post : others })} />{effect.label}</label>
                {step && <div className="nested">
                  {effect.scoped !== false && <Select label="Apply to" value={step.scope} options={scopes.map((id) => [id, titled(id)])} onChange={(scope) => update({ scope })} />}
                  <Settings schema={effect.params} params={step.params} onChange={(params) => update({ params })} />
                </div>}
              </div>
            )
          })}
        </details>
        <button disabled={!photo} onClick={save}>Download PNG, 4096 px</button>
        <button onClick={() => setRecipe(start)}>Reset settings</button>
      </aside>
      <figure>
        <canvas ref={canvas} aria-label="Preview" />
        <figcaption role="status" className={problem ? 'problem' : ''}>{problem || status}</figcaption>
      </figure>
    </main>
  )
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)
