import { expect, test } from '@playwright/test'
import { existsSync, readdirSync, rmSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { save } from '../rendering/support'
import { open, portraits } from './support'

const sheet = new URL('../../node_modules/.cache/rendering/looks/', import.meta.url)

/** Longest edge the renderings are drawn at, and of the smaller copies kept, which smooths fine cells. */
const drawn = 1000
const kept = 700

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
    // Without this, a rendering that fails would leave the one of an earlier run in the sheet.
    const folder = new URL('img/', sheet)
    if (existsSync(folder)) {
      for (const file of readdirSync(folder)) if (file.endsWith(`--${portrait}.webp`)) rmSync(new URL(file, folder))
    }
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

const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;')

function document(list: readonly Item[]): string {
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
body { font: 14px/1.4 system-ui, sans-serif; margin: 1.5rem; background: #f4f4f5; color: #18181b; }
nav a { display: inline-block; margin: 0 .75rem .25rem 0; }
h3 { margin: 1.5rem 0 .5rem; }
small { font-weight: 400; color: #71717a; }
article div { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: .5rem; align-items: end; }
figure { margin: 0; }
img { width: 100%; display: block; }
figcaption { color: #71717a; font-size: 12px; }
</style>
<nav>${groups.map((group) => `<a href="#${id(group)}">${escape(group)}</a>`).join('')}</nav>
${groups.map(section).join('\n')}
</html>
`
}

test('the sheet holds every look and style on all the portraits', async ({ page }) => {
  await open(page)
  const list = await page.evaluate(items)
  const { looks, styles } = await page.evaluate(() => ({
    looks: window.gallery.looks.map(({ id }) => `look-${id}`),
    styles: window.studio.effects.registry.styles.map(({ id }) => `style-${id}`),
  }))
  const html = document(list)
  save('looks/sheet.html', Buffer.from(html).toString('base64'))
  const missing = [...looks, ...styles].flatMap((key) =>
    portraits
      .map((portrait) => `img/${key}--${portrait}.webp`)
      .filter((file) => {
        const path = fileURLToPath(new URL(file, sheet))
        return !html.includes(`src="${file}"`) || !existsSync(path) || !statSync(path).size
      }),
  )
  expect(missing).toEqual([])
})
