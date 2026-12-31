/** The page the binary drives: it draws one job at a time and posts what it draws. */
import { effects, registry, styleGroups } from '../effects'
import {
  createRenderer,
  fitSize,
  fontById,
  fonts,
  isGraph,
  isMerged,
  layersOf,
  leavesMark,
  loadLettering,
  shows,
  type Layer,
  type LayerStatus,
  loadFont,
  missingPicture,
  palettes,
  RecipeError,
  type Photo,
  type Recipe,
  type Picturable,
  type Renderer,
} from '../engine'
import { encodePng, graphVectorNotice, gridStyles, isTextStyle, mergedTextNotice, renderGrid, textSide, toSvg, renderText, textNotice, uncutNotice, uncutNotices } from '../export'
import { looks } from '../looks'
import { hasTransparency } from '../masking'
import { preparePhoto, readPhoto, Refusal, request, withFaces, type Cutting } from './photo'
import { buildPicture, exportName, leftOut, sidesOf, styleIds, writtenSides, type Choices } from './recipe'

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
  /** Pixels of a PNG or SVG. */
  width?: number
  height?: number
  /** Characters in a line of text, and its number of lines. */
  columns?: number
  lines?: number
}

export interface Report {
  renderer: string
  milliseconds: number
  outputs: Output[]
  /** What an output leaves out. */
  notice?: string
  /** Why the job asks for something that cannot be drawn. Nothing was cut out. */
  refused?: string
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
  const posted = await request(`send ${name}.${format}`, `${result}/${name}.${format}`, { method: 'POST', body })
  if (!posted.ok) throw new Error(`result request failed: ${posted.status}`)
}

/** `renderGrid` knows one recipe, so each panel's own is put in as the panels are drawn in order. */
function inTurn(panels: readonly Recipe[]): Renderer {
  let next = 0
  return { ...renderer, render: (photo, _, options) => renderer.render(photo, panels[next++]!, options) }
}

async function drawGrid(job: Job, photo: Photo, styles: readonly string[], panels: readonly Recipe[]): Promise<Output> {
  const recipe = panels[0]!
  const ready = recipe.faceDetail > 0 ? await withFaces(photo) : photo
  const image = await renderGrid(inTurn(panels), ready, recipe, styles)
  const output: Output = { name: '3x2-4k', format: 'png', style: recipe.style.id, width: image.width, height: image.height }
  await post(job.result, output.name, 'png', await encodePng(image))
  return output
}

/** The styles a job draws, one for each picture or panel. Without one, the look or recipe says. */
function stylesOf(job: Job): readonly (string | undefined)[] {
  if (job.grid) return job.grid.length ? job.grid : gridStyles
  return job.style === 'all' ? styleIds() : [job.style]
}

/** The renderer finds a character its font lacks only when it draws. */
async function checkFont({ font, style }: Layer, field: string): Promise<void> {
  const characters = registry.styles.find((each) => each.id === style.id)!.characters?.(style.params) ?? ''
  const loaded = await loadFont(fontById(font))
  const missing = [...characters].find((character) => !loaded.has(character.codePointAt(0)!))
  if (missing !== undefined) throw new RecipeError(field, `the font has no character ${JSON.stringify(missing)}`)
}

/** Whether the job's photo will have a mask, as far as that can be told before it is read. */
const hasMask = ({ mask, matte }: Job): boolean | undefined =>
  mask ? true : matte === 'keep' || matte === 'alpha' ? false : undefined

const holdsText = ({ omitted, layer }: LayerStatus) => !omitted && isTextStyle(layer.style.id, layer.style.params)

/** What a job's format asks of one look, so that nothing is cut out for a job that cannot be drawn. */
async function checkLook(job: Job, recipe: Recipe, mask: boolean, side: boolean): Promise<void> {
  const states = layersOf(recipe, { mask })
  // SVG holds every layer that shows; a text holds one of those drawn. A merged picture holds what
  // it can of its sides, which is told when it is written.
  const drawn = states.filter(job.format === 'svg' ? shows : (each) => !each.omitted)
  const textless = drawn.filter((each) => !holdsText(each))
  if (!side && (job.format === 'svg' ? textless.length : job.format !== 'png' && textless.length === drawn.length)) {
    const id = textless[0]?.layer.style.id ?? recipe.style.id
    throw new Error(`The ${id} style has no ${job.format === 'svg' ? 'SVG' : 'text'} form.`)
  }
  // A text takes its layer's characters whatever the layer's opacity.
  const written = job.format === 'text' || job.text ? states.findLast(holdsText) : undefined
  // A text file without a preview holds that one layer and draws no other.
  const alone = job.format === 'text' && !job.preview && !side
  for (const { index, layer } of states.filter((each) => (!alone && shows(each)) || each === written)) {
    await checkFont(layer, index ? `layers[${index - 1}].style.params` : 'style.params')
  }
  // Also refuses a letter that a text's font lacks. A text file alone leaves out the titles over
  // the picture.
  await loadLettering(alone ? recipe.texts?.filter((each) => each.into) : recipe.texts)
}

/** Whether a look holds characters that the format can be made of. */
function writes(look: Recipe, format: 'svg' | 'text', mask: boolean): boolean {
  const states = layersOf(look, { mask })
  return format === 'svg' ? states.filter(shows).every(holdsText) : states.some((each) => !each.omitted && holdsText(each))
}

/** Every recipe of a job, after all that can be told of it has been checked. */
async function check(job: Job, styles: readonly (string | undefined)[], mask: boolean): Promise<Picturable[]> {
  const version = (job.recipe as { version?: unknown } | undefined)?.version
  if (job.grid && (version === 2 || version === 3)) throw new Error('A style grid shows one look, not a merged picture or a graph.')
  const recipes = styles.map((style) => {
    // A setting of another picture's style is that picture's alone.
    const sets = job.sets?.filter(({ effect }) => effect === style || !styles.includes(effect))
    return buildPicture({ ...job, sets }, style, job.size)
  })
  for (const recipe of recipes) {
    const format = job.format
    const composed = isGraph(recipe) || isMerged(recipe)
    if (format !== 'png' && composed && !writtenSides(recipe, job).some((look) => writes(look, format, mask))) {
      const what = isGraph(recipe) ? 'style drawn from the photo in this graph' : 'side of this merged picture'
      throw new Error(`No ${what} has ${format === 'svg' ? 'an SVG' : 'a text'} form.`)
    }
    for (const look of sidesOf(recipe, job)) await checkLook(job, look, mask, composed)
  }
  return recipes
}

async function run(job: Job): Promise<Report> {
  const start = performance.now()
  const report = (outputs: Output[], notice?: string, refused?: string): Report => {
    const gl = renderer.context
    const info = gl.getExtension('WEBGL_debug_renderer_info')
    return {
      renderer: String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)),
      milliseconds: Math.round(performance.now() - start),
      outputs,
      notice,
      refused,
    }
  }

  const styles = stylesOf(job)
  let recipes: Picturable[]
  let read: ImageData | undefined
  try {
    // A cutout that may or may not be made is taken as made, which draws the most.
    recipes = await check(job, styles, hasMask(job) ?? true).catch(async (error: Error) => {
      // By itself a transparent photo is not cut out, which the photo alone can tell. Its
      // background layers are then not drawn, and what they were refused for does not count.
      if (job.mask || (job.matte ?? 'auto') !== 'auto') throw error
      read = await readPhoto(job.photo).catch(() => undefined)
      if (!read || !hasTransparency(read)) throw error
      return check(job, styles, false)
    })
  } catch (error) {
    return report([], undefined, (error as Error).message)
  }

  let photo: Photo
  try {
    photo = await preparePhoto(job.photo, job, read)
    // A photo that turned out transparent is not cut out, so its background layers are not drawn.
    if (!photo.mask && hasMask(job) === undefined) {
      recipes = await check(job, styles, false).catch((error: Error) => {
        throw new Refusal(error.message)
      })
    }
  } catch (error) {
    if (error instanceof Refusal) return report([], undefined, error.message)
    throw error
  }
  const missing = recipes.some((recipe) => sidesOf(recipe, job).some((look) => missingPicture(photo, look)))
    ? 'The look uses a background picture of its own, and none was given.'
    : undefined
  if (job.grid) return report([await drawGrid(job, photo, styles as string[], recipes as Recipe[])], missing)

  if (recipes.some((recipe) => sidesOf(recipe, job).some((look) => look.faceDetail > 0))) photo = await withFaces(photo)
  const outputs: Output[] = []
  const notices = new Set([...(missing ? [missing] : []), ...leftOut(job)])
  for (const [i, recipe] of recipes.entries()) {
    const style = styles[i]
    const id = isGraph(recipe) ? 'graph' : isMerged(recipe) ? 'merged' : recipe.style.id
    if (!photo.mask) {
      const uncut = isGraph(recipe)
        ? recipe.nodes.flatMap((node) => (node.type === 'mask' && uncutNotice(node)) || [])
        : uncutNotices(recipe)
      for (const notice of uncut) notices.add(notice)
    }
    const name = exportName(job) ?? style ?? (typeof job.recipe === 'string' ? job.recipe : id)
    // What text and SVG are made of: of a graph, the last style from the photo that has that form.
    const written = (format: 'svg' | 'text') =>
      isGraph(recipe) ? writtenSides(recipe, job).findLast((look) => writes(look, format, photo.mask !== undefined)) : recipe
    const { width, height } = fitSize(photo.crop!, job.size)
    const add = async (format: Format, body: Blob | string, size: Partial<Output> = { width, height }) => {
      await post(job.result, name, format, body)
      outputs.push({ name, format, style: style ?? id, ...size })
    }
    const text = async () => {
      const chosen = written('text')
      const side = chosen && textSide(chosen, photo)
      const source = side && layersOf(side, photo).findLast(holdsText)
      if (!chosen || !side || !source) {
        if (isGraph(recipe)) notices.add('No style drawn from the photo in this graph has a text form, so no text was written.')
        else if (isMerged(recipe)) notices.add('No side of this merged picture has a text form, so no text was written.')
        return
      }
      const letters = await renderText(renderer, photo, chosen)
      if (isGraph(recipe)) notices.add(graphVectorNotice)
      else if (isMerged(recipe)) notices.add(mergedTextNotice)
      if (side.texts?.some((each) => !each.into && leavesMark(each))) notices.add(textNotice)
      // Every line has the full width and ends in a newline.
      const lines = letters.split('\n')
      const columns = [...lines[0]!].length
      await add('text', letters, { style: source.layer.style.id, columns, lines: lines.length - 1 })
    }
    if (job.format === 'png') {
      await add('png', await encodePng((await renderer.render(photo, recipe, { size: job.size })).image))
      if (job.text) await text()
      continue
    }
    if (job.preview) await add('png', await encodePng((await renderer.render(photo, recipe, { size: job.size })).image))
    if (job.format === 'svg') {
      const svg = await toSvg(renderer, photo, written('svg')!, { size: job.size })
      if (isGraph(recipe)) notices.add(graphVectorNotice)
      if (svg.notice) notices.add(svg.notice)
      await add('svg', svg.svg)
      if (job.text) await text()
    } else {
      await text()
    }
  }
  return report(outputs, [...notices].join(' ') || undefined)
}

/** A failed request that nothing has named, as of a model's download, still says what failed. */
function named(error: unknown): never {
  if (error instanceof TypeError && error.message === 'Failed to fetch') {
    throw new Error('a download, or a request of the page to this program, failed (Failed to fetch)')
  }
  throw error
}

window.portraitator = { run: (job) => run(job).catch(named), describe: () => catalog }
