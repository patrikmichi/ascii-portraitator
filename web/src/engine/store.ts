interface Entry {
  /** The entries of the same owner, by name. */
  siblings: Map<string, Entry>
  name: string
  value: unknown
  bytes: number
}

/**
 * Keeps values that can be made again, each under an owner and a name, within `budget` bytes
 * in all. The ones used longest ago make room, and a value over the budget is not kept. A
 * value must not refer to its owner, which would keep the owner alive.
 */
export function createStore(budget: number) {
  let owners = new WeakMap<object, Map<string, Entry>>()
  /** The latest used last. */
  const entries = new Set<Entry>()
  let held = 0
  const drop = (entry: Entry) => {
    entries.delete(entry)
    entry.siblings.delete(entry.name)
    held -= entry.bytes
  }
  return {
    get<T>(owner: object, name: string): T | undefined {
      const entry = owners.get(owner)?.get(name)
      if (!entry) return undefined
      entries.delete(entry)
      entries.add(entry)
      return entry.value as T
    },
    set(owner: object, name: string, value: unknown, bytes: number): void {
      let siblings = owners.get(owner)
      if (!siblings) owners.set(owner, (siblings = new Map()))
      const old = siblings.get(name)
      if (old) drop(old)
      if (bytes > budget) return
      for (const entry of entries) {
        if (held + bytes <= budget) break
        drop(entry)
      }
      const entry = { siblings, name, value, bytes }
      siblings.set(name, entry)
      entries.add(entry)
      held += bytes
    },
    /** The bytes of all that is kept. */
    get bytes(): number {
      return held
    },
    /** Drops the values whose names `unwanted` picks, of whichever owner. */
    discard(unwanted: (name: string) => boolean): void {
      for (const entry of entries) if (unwanted(entry.name)) drop(entry)
    },
    /** Drops all of an owner's values, for one that will not be asked for again. */
    release(owner: object): void {
      owners.get(owner)?.forEach(drop)
    },
    clear(): void {
      owners = new WeakMap()
      entries.clear()
      held = 0
    },
  }
}

export type Store = ReturnType<typeof createStore>
