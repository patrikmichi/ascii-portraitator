/** Makes the built editor open without a connection, and offers a newer version when there is one. */
import { webgpuAdapter } from '../../masking/device'
import { modnetFile } from '../../masking/models'
import { loadModelFile } from '../../masking/store'

/** How long the editor has to itself before the large files are fetched. */
const rest = 3000

type Offer = (use: () => void) => void

let offered: (() => void) | undefined
let told: Offer | undefined

/** Calls `offer` once a newer version is ready. `use` changes to it, which reloads the page. */
export function onNewVersion(offer: Offer): () => void {
  told = offer
  if (offered) offer(offered)
  return () => void (told = undefined)
}

async function complete(registration: ServiceWorkerRegistration) {
  const { connection } = navigator as Navigator & { connection?: { saveData?: boolean } }
  if (connection?.saveData) return
  registration.active?.postMessage({ type: 'complete', gpu: (await webgpuAdapter()) !== undefined })
  await loadModelFile(modnetFile, new AbortController().signal)
}

async function register() {
  const registration = await navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`)
  let asked = false
  const use = () => {
    asked = true
    // Another tab may have changed to it already, which leaves only the reload.
    if (registration.waiting) registration.waiting.postMessage({ type: 'use' })
    else location.reload()
  }
  // A page is only ever reloaded by its own user's choice.
  navigator.serviceWorker.addEventListener('controllerchange', () => asked && location.reload())
  const offer = () => {
    // Without a controller there is no older version that this one would replace.
    if (!registration.waiting || !navigator.serviceWorker.controller) return
    offered = use
    told?.(use)
  }
  offer()
  const watch = () => registration.installing?.addEventListener('statechange', offer)
  watch()
  registration.addEventListener('updatefound', watch)

  await navigator.serviceWorker.ready
  setTimeout(() => void complete(registration).catch((error) => console.warn('Not everything is kept for use offline', error)), rest)
}

/**
 * The local program serves only the address 127.0.0.1, and refuses any other name. There a worker
 * would do nothing but show an older editor than the program holds.
 */
export function registerOffline(): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator) || location.hostname === '127.0.0.1') return
  const start = () => void register().catch((error) => console.warn('The editor cannot be kept for use offline', error))
  // The first visit is not to share its connection with what only later ones need.
  if (document.readyState === 'complete') start()
  else addEventListener('load', start, { once: true })
}
