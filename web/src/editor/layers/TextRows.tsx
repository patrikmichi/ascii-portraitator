import { TypeIcon } from 'lucide-react'
import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { maxTexts, type Text } from '../../engine'
import type { SectionProps } from '../inspector/context'
import { addedText, changedText, movedText, textLabel, textsOf } from '../text/texts'
import { blendOptions } from './blends'
import { Eye, Handle, rowClass, RowMenu } from './RowParts'
import { useReorder } from './useReorder'

interface Props extends Pick<SectionProps, 'recipe' | 'disabled' | 'change'> {
  chosen: number | undefined
  onChoose(index: number): void
  onDelete(index: number): void
  announce(message: string): void
}

/** The texts, which lie over all the layers, from the top down. */
export function TextRows({ recipe, disabled, change, chosen, onChoose, onDelete, announce }: Props) {
  const texts = textsOf(recipe)
  const count = texts.length
  const rows = useRef<(HTMLButtonElement | null)[]>([])
  const [focus, setFocus] = useState<number>()
  useEffect(() => {
    if (focus === undefined) return
    rows.current[focus]?.focus()
    setFocus(undefined)
  }, [focus])
  const move = (from: number, to: number) => {
    if (to < 0 || to >= count || to === from) return
    change((now) => movedText(now, from, to))
    onChoose(to)
    announce(`${textLabel(texts[from]!)} moved to ${to + 1} of ${count}`)
  }
  const { row, handle, lifted } = useReorder(count, disabled, move)
  const keys = (event: KeyboardEvent, index: number) => {
    if (!event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return
    event.preventDefault()
    const to = index + (event.key === 'ArrowUp' ? 1 : -1)
    move(index, to)
    if (to >= 0 && to < count) setFocus(to)
  }
  if (!count) return null
  return (
    <ul aria-label="Texts" className="-mx-2 flex flex-col border-b pb-1">
      {texts
        .map((text, index) => ({ text, index }))
        .toReversed()
        .map(({ text, index }) => {
          const title = textLabel(text)
          const hidden = text.hidden === true
          return (
            <li key={index} {...row(index)}>
              <div className={rowClass(index === chosen, lifted(index))}>
                <Handle movable={count > 1} {...handle(index)} />
                <button
                  ref={(element) => void (rows.current[index] = element)}
                  type="button"
                  aria-pressed={index === chosen}
                  aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
                  disabled={disabled}
                  onClick={() => onChoose(index)}
                  onKeyDown={(event) => keys(event, index)}
                  className="flex min-w-0 flex-1 items-center gap-2.5 rounded-md py-1 pl-0.5 text-left"
                >
                  <span className={`flex size-10 shrink-0 items-center justify-center rounded-md border bg-muted ${hidden ? 'opacity-40' : ''}`}>
                    <TypeIcon className="size-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className={`block truncate text-sm ${hidden ? 'text-muted-foreground' : ''}`} title={title}>
                      {title}
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">{described(text)}</span>
                  </span>
                </button>
                <Eye title={title} hidden={hidden} disabled={disabled} onClick={() => change((now) => changedText(now, index, { hidden: !hidden }))} />
                <RowMenu
                  title={title}
                  disabled={disabled}
                  full={count >= maxTexts}
                  top={index === count - 1}
                  bottom={index === 0}
                  only={false}
                  onDuplicate={() => {
                    change((now) => addedText(now, textsOf(now)[index]!, index + 1))
                    onChoose(index + 1)
                  }}
                  onUp={() => move(index, index + 1)}
                  onDown={() => move(index, index - 1)}
                  onDelete={() => onDelete(index)}
                />
              </div>
            </li>
          )
        })}
    </ul>
  )
}

function described({ hidden, into, blend, opacity }: Text): string {
  if (hidden) return 'Hidden'
  const parts = [into ? "In the picture's style" : 'Plain', blend !== 'normal' && blendOptions.find(({ value }) => value === blend)!.label, opacity < 1 && `${Math.round(opacity * 100)}%`]
  return parts.filter(Boolean).join(' · ')
}
