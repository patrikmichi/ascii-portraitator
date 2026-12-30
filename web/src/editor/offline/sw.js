// The build puts `files` and `version` above this: the built files by when they are needed, and a
// hash of them all.
/* global files, version */

const prefix = 'portraitator-app-'
const current = prefix + version
const address = (path) => new URL(path, self.registration.scope).href

/** Puts files in this version's cache, all of them or an error. */
async function keep(paths) {
  const cache = await caches.open(current)
  await Promise.all(
    paths.map(async (path) => {
      const at = address(path)
      if (await cache.match(at)) return
      // A built asset is named after its content, so one kept by an earlier version is the same.
      const had = path.startsWith('assets/') && (await caches.match(at, { ignoreVary: true }))
      // Anything else is asked for again, which the server answers with "not changed" where it is.
      const response = had || (await fetch(at, { cache: 'no-cache' }))
      if (!response.ok) throw new Error(`${path} could not be kept: ${response.status}`)
      await cache.put(at, response)
    }),
  )
}

/** This version's file, or that of an earlier one, which an open page of it may still ask for. */
async function kept(at) {
  const names = (await caches.keys()).filter((name) => name.startsWith(prefix) && name !== current)
  for (const name of [current, ...names.reverse()]) {
    const found = await (await caches.open(name)).match(at, { ignoreVary: true })
    if (found) return found
  }
}

/** Fetches what is needed later, and lets the earlier versions go once no page can be using one. */
async function complete(gpu) {
  await keep([...files.later, ...(gpu ? files.gpu : [])])
  // A newer version that waits has its own files, which are not this one's to let go.
  if (self.registration.installing || self.registration.waiting) return
  if ((await self.clients.matchAll({ type: 'window' })).length > 1) return
  // They are listed as they were made, so that those before this one are the earlier versions.
  const names = await caches.keys()
  for (const name of names.slice(0, names.indexOf(current))) {
    if (name.startsWith(prefix)) await caches.delete(name)
  }
}

self.addEventListener('install', (event) => event.waitUntil(keep(files.now)))
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))

self.addEventListener('message', (event) => {
  // The page asks for a new version to take over, when its user chose that.
  if (event.data?.type === 'use') void self.skipWaiting()
  if (event.data?.type === 'complete') event.waitUntil(complete(event.data.gpu))
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== location.origin) return
  const { pathname } = new URL(self.registration.scope)
  // The local program's calls and its launch links are always its own to answer.
  if (url.pathname.startsWith(`${pathname}api/`) || url.searchParams.has('code')) return
  const editor = request.mode === 'navigate' && (url.pathname === pathname || url.pathname === `${pathname}index.html`)
  event.respondWith(kept(editor ? address('./') : request).then((found) => found ?? fetch(request)))
})
