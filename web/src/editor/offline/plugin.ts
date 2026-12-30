import { createHash } from 'node:crypto'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { join, relative, resolve, sep } from 'node:path'
import type { Plugin } from 'vite'

/** What the built editor does not fetch: licenses, the headless page and the worker itself. */
const unused = /(^|\/)\.|\.(txt|md)$|^headless\.html$|^sw\.js$|^_/
/** The runtime of the cutout on a graphics card, which only a device with one asks for. */
const gpu = /^assets\/ort-wasm[^/]*\.jspi-/
/** Large, and first needed by a cutout: fetched once the editor is up. */
const later = /^assets\/ort-wasm/
/** The page keeps the cutout model itself, in the store that it reads it from. */
const model = /^models\//

/** Writes the service worker of a build, told what the build holds. */
export function offline(source: URL): Plugin {
  let out = ''
  return {
    name: 'offline',
    apply: 'build',
    configResolved: ({ root, build }) => void (out = resolve(root, build.outDir)),
    async closeBundle() {
      const found = await readdir(out, { recursive: true, withFileTypes: true })
      const paths = found
        .filter((entry) => entry.isFile())
        .map((entry) => relative(out, join(entry.parentPath, entry.name)).split(sep).join('/'))
        .filter((path) => !unused.test(path))
        .sort()
      const hash = createHash('sha256')
      for (const path of paths) hash.update(path).update(await readFile(join(out, path)))
      const rest = paths.filter((path) => !model.test(path))
      const files = {
        // The page is asked for by its folder's address.
        now: rest.filter((path) => !later.test(path)).map((path) => (path === 'index.html' ? './' : path)),
        later: rest.filter((path) => later.test(path) && !gpu.test(path)),
        gpu: rest.filter((path) => gpu.test(path)),
      }
      const worker = await readFile(source, 'utf8')
      const head = `const files = ${JSON.stringify(files)}\nconst version = '${hash.digest('hex').slice(0, 16)}'\n`
      await writeFile(join(out, 'sw.js'), head + worker)
    },
  }
}
