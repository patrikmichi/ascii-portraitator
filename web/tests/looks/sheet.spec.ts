import { expect, test } from '@playwright/test'
import { existsSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { save } from '../rendering/support'
import { clear, open, output, portraits } from './support'

/** Longest edge the renderings are drawn at, and of the smaller copies kept, which smooths fine cells. */
const drawn = 1000
const kept = 700
/** The loops of the motions: their longest edge, frames a second and the portraits they are shown on. */
const moving = 400
const rate = 24
const movers = ['grey-studio', 'curls', 'dark-on-dark']

// Software drawing makes the sheet take minutes, so continuous integration builds it on one system.
test.skip(!!process.env.CI && process.platform !== 'linux', 'the sheet is built on Linux')

interface Item {
  key: string
  title: string
  detail: string
  group: string
}

/** Every look, then every style with its default settings, both by style group. */
const items = () => {
  const { looks, styleGroups } = window.gallery
  const grouped = styleGroups.flatMap(({ label, styles }) =>
    styles.flatMap((style) =>
      looks
        .filter(({ recipe }) => recipe.style.id === style)
        .map(({ id, name, recipe }) => ({
          key: `look-${id}`,
          title: name,
          detail: `${id}: ${style}, ${recipe.color.mode}, ${recipe.backdrop} backdrop`,
          group: `Looks: ${label}`,
          recipe,
        })),
    ),
  )
  const plain = styleGroups.flatMap(({ label, styles }) =>
    styles.map((style) => ({
      key: `style-${style}`,
      title: style,
      detail: 'default settings',
      group: `Styles: ${label}`,
      recipe: window.studio.effects.parseRecipe({ version: 1, style: { id: style } }),
    })),
  )
  return [...grouped, ...plain]
}

for (const portrait of portraits) {
  test(`renders every look and style, ${portrait}`, async ({ page }) => {
    test.setTimeout(900_000)
    clear('img/', (file) => file.endsWith(`--${portrait}.webp`))
    await open(page)
    const list = await page.evaluate(items)
    for (const { key, recipe } of list) {
      const image = await page.evaluate(
        async ({ recipe, portrait, drawn, kept }) => {
          const { render, thumbnail } = window.gallery
          return thumbnail(await render(portrait, recipe, drawn), kept)
        },
        { recipe, portrait, drawn, kept },
      )
      save(`looks/img/${key}--${portrait}.webp`, image)
    }
  })
}

for (const portrait of movers) {
  test(`renders every motion as a loop, ${portrait}`, async ({ page }) => {
    test.setTimeout(900_000)
    clear('loops/', (file) => file.includes(`--${portrait}--`))
    await open(page)
    for (const id of await page.evaluate(() => window.gallery.motions.map(({ id }) => id))) {
      const { image, frames } = await page.evaluate(
        ({ id, portrait, moving, rate }) => {
          const { motions, loop } = window.gallery
          return loop(portrait, motions.find((each) => each.id === id)!.recipe, moving, rate)
        },
        { id, portrait, moving, rate },
      )
      save(`looks/loops/${id}--${portrait}--${frames}.webp`, image)
    }
  })
}

interface Loop {
  id: string
  name: string
  /** A file and its number of frames for each portrait. */
  files: readonly { portrait: string; file: string; frames: number }[]
}

const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;')

/**
 * Plays each loop from the frames laid out in its image, only while it is in view: all the images
 * decoded at once take more memory than a browser keeps.
 */
const player = (across: number) => `<script>
const playing = new Map()
const draw = (now) => {
  for (const [canvas, image] of playing) {
    if (!image.naturalWidth) continue
    const frames = Number(canvas.dataset.frames)
    const width = image.naturalWidth / ${across}
    const height = image.naturalHeight / Math.ceil(frames / ${across})
    const i = Math.floor((now / 1000) * ${rate}) % frames
    if (canvas.width !== width) Object.assign(canvas, { width, height })
    const context = canvas.getContext('2d')
    context.clearRect(0, 0, width, height)
    context.drawImage(image, (i % ${across}) * width, Math.floor(i / ${across}) * height, width, height, 0, 0, width, height)
  }
  requestAnimationFrame(draw)
}
const inView = new IntersectionObserver((entries) => {
  for (const { target, isIntersecting } of entries) {
    if (!isIntersecting) playing.delete(target)
    else {
      const image = new Image()
      image.src = target.dataset.src
      playing.set(target, image)
    }
  }
})
for (const canvas of document.querySelectorAll('canvas[data-frames]')) inView.observe(canvas)
requestAnimationFrame(draw)
</script>`

function document(list: readonly Item[], loops: readonly Loop[], across: number): string {
  const groups = [...new Set(list.map(({ group }) => group))]
  const id = (group: string) => group.toLowerCase().replace(/\W+/g, '-')
  const figure = (key: string, portrait: string) =>
    `<figure><a href="img/${key}--${portrait}.webp"><img loading="lazy" src="img/${key}--${portrait}.webp" alt="${portrait}"></a><figcaption>${portrait}</figcaption></figure>`
  const section = (group: string) => `<section id="${id(group)}"><h2>${escape(group)}</h2>${list
    .filter((item) => item.group === group)
    .map(
      ({ key, title, detail }) =>
        `<article id="${key}"><h3>${escape(title)} <small>${escape(detail)}</small></h3><div>${portraits
          .map((portrait) => figure(key, portrait))
          .join('')}</div></article>`,
    )
    .join('')}</section>`
  return `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<title>Portraitator looks and styles</title>
<style>
canvas { width: 100%; aspect-ratio: 4 / 5; object-fit: contain; display: block; }
#motions div { grid-template-columns: repeat(3, minmax(0, 1fr)); }
body { font: 14px/1.4 system-ui, sans-serif; margin: 1.5rem; background: #f4f4f5; color: #18181b; }
nav a { display: inline-block; margin: 0 .75rem .25rem 0; }
h3 { margin: 1.5rem 0 .5rem; }
small { font-weight: 400; color: #71717a; }
article div { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: .5rem; align-items: end; }
figure { margin: 0; }
img { width: 100%; display: block; }
figcaption { color: #71717a; font-size: 12px; }
</style>
<nav><a href="#motions">Motions</a>${groups.map((group) => `<a href="#${id(group)}">${escape(group)}</a>`).join('')}</nav>
<section id="motions"><h2>Motions</h2>${loops
    .map(
      (loop) =>
        `<article id="${loop.id}"><h3>${escape(loop.name)} <small>${loop.id}</small></h3><div>${loop.files
          .map(({ portrait, file, frames }) => `<figure><canvas data-src="${file}" data-frames="${frames}" role="img" aria-label="${loop.name}, ${portrait}"></canvas><figcaption>${portrait}</figcaption></figure>`)
          .join('')}</div></article>`,
    )
    .join('')}</section>
${groups.map(section).join('\n')}
${player(across)}
</html>
`
}

test('the sheet holds every look and style on all the portraits', async ({ page }) => {
  await open(page)
  const list = await page.evaluate(items)
  const { looks, styles, motions, across } = await page.evaluate(() => ({
    looks: window.gallery.looks.map(({ id }) => `look-${id}`),
    styles: window.studio.effects.registry.styles.map(({ id }) => `style-${id}`),
    motions: window.gallery.motions.map(({ id, name, recipe }) => ({ id, name, seconds: recipe.motion?.seconds ?? 3 })),
    across: window.gallery.across,
  }))
  const loops = motions.map(({ id, name, seconds }) => ({
    id,
    name,
    files: movers.map((portrait) => ({ portrait, file: `loops/${id}--${portrait}--${seconds * rate}.webp`, frames: seconds * rate })),
  }))
  const html = document(list, loops, across)
  save('looks/sheet.html', Buffer.from(html).toString('base64'))
  const images = [...looks, ...styles].flatMap((key) => portraits.map((portrait) => `img/${key}--${portrait}.webp`))
  const missing = [...images, ...loops.flatMap(({ files }) => files.map(({ file }) => file))].filter((file) => {
    const path = fileURLToPath(new URL(file, output))
    return !html.includes(`src="${file}"`) || !existsSync(path) || !statSync(path).size
  })
  expect(missing).toEqual([])
})
