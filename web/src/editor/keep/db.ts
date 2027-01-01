/** The one kept work of this address, in parts, so that each is written only when it changes. */
const database = 'portraitator-work'
const store = 'work'

export type Entries = Partial<Record<'settings' | 'photo' | 'mask' | 'picture' | 'pictures', unknown>>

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
 * Writes what is named, all or nothing; `undefined` removes an entry. Where `holds` names the
 * photo the store should have, `null` for none, nothing is written beside another, which the same
 * transaction looks at first. Into an emptied store only a write with its own photo goes.
 *
 * With `closing` the request is on its way when this returns, which a tab that is being closed
 * needs, and there is no time to look.
 */
export async function writeEntries(db: IDBDatabase, entries: Entries, holds?: string | null, closing = false): Promise<void> {
  const transaction = db.transaction(store, 'readwrite')
  const written = done(transaction)
  let failure: unknown
  const put = () => {
    try {
      for (const [key, value] of Object.entries(entries)) {
        if (value === undefined) transaction.objectStore(store).delete(key)
        else transaction.objectStore(store).put(value, key)
      }
      if (closing) transaction.commit()
    } catch (error) {
      // What was put before it must not arrive on its own.
      failure = error
      transaction.abort()
    }
  }
  if (closing || holds === undefined) put()
  else {
    const photo = transaction.objectStore(store).get('photo')
    photo.onsuccess = () => {
      const id = (photo.result as { id?: string } | undefined)?.id ?? null
      if (id === holds || (id === null && entries.photo)) return put()
      failure = new Error('The store holds another photo than this tab wrote or read.')
      transaction.abort()
    }
  }
  return written.catch((error: unknown) => {
    throw failure ?? error
  })
}

/** Clears the store if what it holds, seen in the same transaction, is still what `still` says. */
export function clearIf(db: IDBDatabase, still: (entries: Entries) => boolean): Promise<boolean> {
  const transaction = db.transaction(store, 'readwrite')
  const all = transaction.objectStore(store)
  const written = done(transaction)
  const keys = all.getAllKeys()
  const values = all.getAll()
  let cleared = false
  values.onsuccess = () => {
    cleared = still(Object.fromEntries(keys.result.map((key, i) => [key, values.result[i]])))
    if (cleared) all.clear()
  }
  return written.then(() => cleared)
}

export function clearEntries(db: IDBDatabase): Promise<void> {
  const transaction = db.transaction(store, 'readwrite')
  const written = done(transaction)
  transaction.objectStore(store).clear()
  return written
}
