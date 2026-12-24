/** The page the binary drives: it draws one job at a time and posts what it draws. */
import { effects, registry, styleGroups } from '../effects'
import { createRenderer, fitSize, fonts, palettes, type Photo, type Recipe, type Renderer } from '../engine'
import { encodePng, gridStyles, isTextStyle, renderGrid, toSvg, toText } from '../export'
import { looks } from '../looks'
import { preparePhoto, withFaces, type Cutting } from './photo'
import { buildRecipe, styleIds, type Choices } from './recipe'

type Format = 'png' | 'svg' | 'text'

/** The photo and mask URLs each work once, and so does each output under `result`. */
export interface Job extends Choices, Cutting {
  photo: string
  result: string
  /** Longest edge of the PNG and SVG. */
  size: number
  format: Format
  /** Also writes text, for the styles that have it. */
  text?: boolean
  /** Also draws a PNG beside SVG or text. */
  preview?: boolean
  /** Draws these styles in one PNG, or the standard six when empty. */
  grid?: string[]
}

export interface Output {
  name: string
  format: Format
  style: string
  width: number
  height: number
}

export interface Report {
  renderer: string
  milliseconds: number
  outputs: Output[]
  /** What an output leaves out. */
  notice?: string
}

declare global {
  interface Window {
    portraitator: { run(job: Job): Promise<Report>; describe(): typeof catalog }
  }
}

const renderer = createRenderer(registry)

/** Everything a recipe can name. */
const catalog = {
  looks: looks.map(({ id, name, recipe }) => ({ id, name, style: recipe.style.id })),
  styles: styleGroups.flatMap((group) =>
    group.styles.map((id) => {
      const { label, params } = registry.styles.find((style) => style.id === id)!
      return { id, label, group: group.label, params }
    }),
  ),
  adjustments: effects.filter((effect) => effect.kind === 'adjust').map(({ id, params }) => ({ id, params })),
  post: registry.post.map(({ id, label, params, scoped }) => ({ id, label, params, scoped: scoped !== false })),
  palettes,
  fonts: fonts.map(({ id, label }) => ({ id, label })),
}

async function post(result: string, name: string, format: Format, body: Blob | string): Promise<void> {
  const posted = await fetch(`${result}/${name}.${format}`, { method: 'POST', body })
  if (!posted.ok) throw new Error(`result request failed: ${posted.status}`)
}

/** `renderGrid` sets each style's own settings, so a number of columns for all of them goes in here. */
function withColumns(columns: number | undefined): Renderer {
  if (columns === undefined) return renderer
  return {
    ...renderer,
    render: (photo: Photo, recipe: Recipe, options) =>
      renderer.render(photo, { ...recipe, style: { ...recipe.style, params: { ...recipe.style.params, columns } } }, options),
  }
}

async function drawGrid(job: Job, photo: Photo): Promise<Output> {
  const styles = job.grid!.length ? job.grid! : gridStyles
  const unknown = styles.find((id) => !styleIds().includes(id) && id !== 'dense')
  if (unknown !== undefined) throw new Error(`Unknown style ${JSON.stringify(unknown)}. Choose from ${styleIds().join(', ')}.`)
  // The grid sets the columns of every style itself.
  const recipe = buildRecipe({ ...job, columns: undefined }, undefined, job.size)
  const ready = recipe.faceDetail > 0 ? await withFaces(photo) : photo
  const image = await renderGrid(withColumns(job.columns), ready, recipe, styles)
  const output: Output = { name: '3x2-4k', format: 'png', style: recipe.style.id, width: image.width, height: image.height }
  await post(job.result, output.name, 'png', await encodePng(image))
  return output
}

async function run(job: Job): Promise<Report> {
  const start = performance.now()
  const report = (outputs: Output[], notice?: string): Report => {
    const gl = renderer.context
    const info = gl.getExtension('WEBGL_debug_renderer_info')
    return {
      renderer: String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)),
      milliseconds: Math.round(performance.now() - start),
      outputs,
      notice,
    }
  }

  // Every recipe is checked before the photo is read or sent anywhere.
  const styles = job.style === 'all' ? styleIds() : [job.style]
  const recipes = job.grid
    ? []
    : styles.map((style) => ({ style, recipe: buildRecipe(job, style, job.size) }))
  if (job.grid) buildRecipe({ ...job, columns: undefined }, undefined, job.size)
  for (const { recipe } of recipes) {
    const { id, params } = recipe.style
    if (job.format !== 'png' && !isTextStyle(id, params)) {
      throw new Error(`The ${id} style has no ${job.format === 'svg' ? 'SVG' : 'text'} form.`)
    }
  }

  let photo = await preparePhoto(job.photo, job)
  if (job.grid) return report([await drawGrid(job, photo)])

  if (recipes.some(({ recipe }) => recipe.faceDetail > 0)) photo = await withFaces(photo)
  const outputs: Output[] = []
  let notice: string | undefined
  for (const { style, recipe } of recipes) {
    const name = style ?? (typeof job.recipe === 'string' ? job.recipe : recipe.style.id)
    const { width, height } = fitSize(photo.crop!, job.size)
    const add = async (format: Format, body: Blob | string) => {
      await post(job.result, name, format, body)
      outputs.push({ name, format, style: style ?? recipe.style.id, width, height })
    }
    const { id, params } = recipe.style
    const text = async () => {
      const kind = isTextStyle(id, params) ? id : undefined
      if (kind) await add('text', toText(await renderer.cells(photo, recipe), kind))
    }
    if (job.format === 'png') {
      await add('png', await encodePng((await renderer.render(photo, recipe, { size: job.size })).image))
      if (job.text) await text()
      continue
    }
    if (job.preview) await add('png', await encodePng((await renderer.render(photo, recipe, { size: job.size })).image))
    if (job.format === 'svg') {
      const svg = await toSvg(renderer, photo, recipe, { size: job.size })
      notice = svg.notice
      await add('svg', svg.svg)
      if (job.text) await text()
    } else {
      await text()
    }
  }
  return report(outputs, notice)
}

window.portraitator = { run, describe: () => catalog }
