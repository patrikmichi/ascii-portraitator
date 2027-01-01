/** A search over everything that can be added, with the arrows to move in what it finds. */
import { SearchIcon } from 'lucide-react'
import { useId, useState, type KeyboardEvent, type Ref } from 'react'
import { found, type Entry } from './catalog'

/** What is dragged from a list onto the canvas: the key of an entry. */
export const entryType = 'application/x-portraitator-node'

interface Props {
  ref?: Ref<HTMLInputElement>
  label: string
  entries: readonly Entry[]
  autoFocus?: boolean
  onChoose(entry: Entry): void
}

export function AddList({ ref, label, entries, autoFocus, onChoose }: Props) {
  const id = useId()
  const [query, setQuery] = useState('')
  const [at, setAt] = useState(0)
  const listed = found(entries, query)
  const active = listed[Math.min(at, listed.length - 1)]
  const optionId = (entry: Entry) => `${id}-${entry.key}`
  const groups = [...new Set(listed.map((entry) => entry.group))]

  const onKeyDown = (event: KeyboardEvent) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key]
    if (step) {
      const next = (Math.min(at, listed.length - 1) + step + listed.length) % listed.length
      setAt(next)
      document.getElementById(optionId(listed[next]!))?.scrollIntoView({ block: 'nearest' })
    } else if (event.key === 'Enter' && active) onChoose(active)
    else return
    event.preventDefault()
  }

  return (
    <div className="group/add flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center gap-2 border-b px-2.5 focus-within:border-ring">
        <SearchIcon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
        <input
          ref={ref}
          autoFocus={autoFocus}
          role="combobox"
          aria-label={label}
          aria-expanded="true"
          aria-controls={`${id}-list`}
          aria-activedescendant={active && optionId(active)}
          placeholder={label}
          className="h-10 min-w-0 flex-1 bg-transparent text-sm outline-none! placeholder:text-muted-foreground"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value)
            setAt(0)
          }}
          onKeyDown={onKeyDown}
        />
      </div>
      {!listed.length && <p className="px-3 py-2 text-sm text-muted-foreground">Nothing found.</p>}
      <div id={`${id}-list`} role="listbox" aria-label={label} tabIndex={-1} className="min-h-0 flex-1 overflow-y-auto p-1">
        {groups.map((group) => (
          <div key={group} role="group" aria-label={group}>
            <p aria-hidden="true" className="px-2 pt-2 pb-1 text-xs text-muted-foreground">
              {group}
            </p>
            {listed
              .filter((entry) => entry.group === group)
              .map((entry) => (
                <div
                  key={entry.key}
                  id={optionId(entry)}
                  role="option"
                  aria-selected={entry === active}
                  draggable
                  onDragStart={(event) => event.dataTransfer.setData(entryType, entry.key)}
                  onClick={() => onChoose(entry)}
                  className="cursor-pointer rounded-md px-2 py-1.5 text-sm hover:bg-accent group-focus-within/add:aria-selected:bg-accent pointer-coarse:py-2.5"
                >
                  {entry.label}
                </div>
              ))}
          </div>
        ))}
      </div>
    </div>
  )
}
