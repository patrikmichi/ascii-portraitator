/** A search over everything that can be added, with the arrows to move in what it finds. */
import { SearchIcon } from 'lucide-react'
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode, type Ref } from 'react'
import { LookPicture } from '../LookPicture'
import type { EditorPhoto } from '../photo'
import { found, type Entry, type Sample } from './catalog'

/** What is dragged from a list onto the canvas: the key of an entry. */
export const entryType = 'application/x-portraitator-node'

/** Drawn once it has been scrolled to, so that a long list costs only what is looked at. */
function Picture({ photo, sample: { slot, recipe, edge } }: { photo: EditorPhoto | undefined; sample: Sample }) {
  const box = useRef<HTMLSpanElement>(null)
  const [seen, setSeen] = useState(false)
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry!.isIntersecting) return
      setSeen(true)
      observer.disconnect()
    })
    observer.observe(box.current!)
    return () => observer.disconnect()
  }, [])
  return (
    <span ref={box} className="block size-10 shrink-0 overflow-hidden rounded-sm bg-muted">
      {seen && <LookPicture photo={photo} slot={slot} recipe={recipe} {...(edge && { edge })} />}
    </span>
  )
}

interface Props {
  ref?: Ref<HTMLInputElement>
  label: string
  entries: readonly Entry[]
  /** The photo that the samples of styles and looks are drawn on. */
  photo?: EditorPhoto | undefined
  autoFocus?: boolean
  /** What follows the last entry. */
  after?: ReactNode
  onChoose(entry: Entry): void
}

export function AddList({ ref, label, entries, photo, autoFocus, after, onChoose }: Props) {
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
      <div className="min-h-0 flex-1 overflow-y-auto">
      <div id={`${id}-list`} role="listbox" aria-label={label} tabIndex={-1} className="p-1">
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
                  className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-accent group-focus-within/add:aria-selected:bg-accent pointer-coarse:py-2.5"
                >
                  {entry.sample && <Picture photo={photo} sample={entry.sample} />}
                  {entry.label}
                </div>
              ))}
          </div>
        ))}
      </div>
      {after}
      </div>
    </div>
  )
}
