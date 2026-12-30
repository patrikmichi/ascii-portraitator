import '../looks/harness'
import { loopSeconds, type Recipe } from '../../src/engine'

const { engine, effects } = window.studio

/** 95th percentile and median of the time to the next frame, in ms. */
export interface Times {
  p95: number
  median: number
}

/** The time each of `frames` frames of a still photo takes until the graphics processor is done with it. */
async function measure(recipe: Recipe, frames = 100, size = 720, name = 'grey-studio'): Promise<Times> {
  // The frames of the recipe's loop at 24 a second.
  const loop = (recipe.motion?.seconds ?? loopSeconds.default) * 24
  const renderer = engine.createRenderer(effects.registry)
  const photo = await window.gallery.photo(name)
  const times: number[] = []
  try {
    // The first frame makes what the others keep.
    for (let i = -1; i < frames; i++) {
      const from = performance.now()
      const bitmap = await renderer.renderBitmap(photo, recipe, { size, preview: true, phase: ((i + loop) % loop) / loop })
      await renderer.finished()
      if (i >= 0) times.push(performance.now() - from)
      bitmap.close()
    }
  } finally {
    renderer.dispose()
  }
  times.sort((a, b) => a - b)
  const at = (share: number) => Math.round(times[Math.ceil(share * times.length) - 1]! * 10) / 10
  return { p95: at(0.95), median: at(0.5) }
}

/** What draws: a name with SwiftShader or llvmpipe in it is the processor, not a graphics card. */
function device(): string {
  const gl = new OffscreenCanvas(1, 1).getContext('webgl2')!
  const info = gl.getExtension('WEBGL_debug_renderer_info')
  return String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER))
}

/** Every style at its default settings, then every ready-made motion. */
const recipes = (): [name: string, recipe: Recipe][] => [
  ...effects.registry.styles.map(({ id }): [string, Recipe] => [id, effects.parseRecipe({ version: 1, style: { id } })]),
  ...window.gallery.motions.map(({ id, recipe }): [string, Recipe] => [id, recipe]),
]

const speed = {
  device,
  names: () => recipes().map(([name]) => name),
  measure: (name: string) => measure(recipes().find(([each]) => each === name)![1]),
}

declare global {
  interface Window {
    speed: typeof speed
  }
}

window.speed = speed

const button = document.querySelector('button')!
const body = document.querySelector('tbody')!
const note = document.querySelector('#note')!

button.addEventListener('click', async () => {
  button.disabled = true
  body.replaceChildren()
  const names = speed.names()
  const styles = effects.registry.styles.length
  const rows: (Times & { name: string })[] = []
  for (const name of names) {
    note.textContent = `Measuring ${name}, ${rows.length + 1} of ${names.length}. Keep this tab in front.`
    const row = { name, ...(await speed.measure(name)) }
    rows.push(row)
    const line = body.insertRow()
    for (const value of [row.name, row.median, row.p95, row.p95 <= 40 ? 'yes' : 'no']) line.insertCell().textContent = String(value)
  }
  const within = rows.slice(0, styles).filter(({ p95 }) => p95 <= 40).length
  const summary = `${within} of ${styles} styles draw the next frame within 40 ms at 720px (95th percentile). ${device()}`
  note.textContent = summary
  document.querySelector('textarea')!.value = [summary, 'name\tmedian ms\tp95 ms', ...rows.map((r) => `${r.name}\t${r.median}\t${r.p95}`)].join('\n')
  button.disabled = false
})
