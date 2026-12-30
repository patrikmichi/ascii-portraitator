/** The one kept work of this address, in parts, so that each is written only when it changes. */
const database = 'portraitator-work'
const store = 'work'

export type Entries = Partial<Record<'settings' | 'photo' | 'mask' | 'picture', unknown>>

const result = <T>(request: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })

const done = (transaction: IDBTransaction): Promise<void> =>
  new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve()
    transaction.onabort = () => reject(transaction.error)
  })

/** Rejects where the browser gives no storage, and with a `VersionError` where a newer editor changed it. */
export async function openStore(): Promise<IDBDatabase> {
  const opening = indexedDB.open(database, 1)
  opening.onupgradeneeded = () => opening.result.createObjectStore(store)
  const opened = await result(opening)
  // A newer editor in another tab may change the database, which an open one would hold up.
  opened.onversionchange = () => opened.close()
  return opened
}

export async function readEntries(db: IDBDatabase): Promise<Entries> {
  const all = db.transaction(store).objectStore(store)
  const [keys, values] = await Promise.all([result(all.getAllKeys()), result(all.getAll())])
  return Object.fromEntries(keys.map((key, i) => [key, values[i]]))
}

/**
 * Writes what is named, all or nothing; `undefined` removes an entry. The request is on its way
 * when this returns, which a tab that is being closed needs.
 */
export async function writeEntries(db: IDBDatabase, entries: Entries): Promise<void> {
  const transaction = db.transaction(store, 'readwrite')
  const written = done(transaction)
  try {
    for (const [key, value] of Object.entries(entries)) {
      if (value === undefined) transaction.objectStore(store).delete(key)
      else transaction.objectStore(store).put(value, key)
    }
    transaction.commit()
  } catch (error) {
    // What was put before it must not arrive on its own.
    transaction.abort()
    written.catch(() => {})
    throw error
  }
  return written
}

export function clearEntries(db: IDBDatabase): Promise<void> {
  const transaction = db.transaction(store, 'readwrite')
  const written = done(transaction)
  transaction.objectStore(store).clear()
  return written
}
