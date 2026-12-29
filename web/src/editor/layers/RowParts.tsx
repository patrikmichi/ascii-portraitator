import { EllipsisVerticalIcon, EyeIcon, EyeOffIcon, GripVerticalIcon } from 'lucide-react'
import { useRef, type HTMLAttributes } from 'react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { IconButton } from '../IconButton'

export const rowClass = (picked: boolean, lifted: boolean) =>
  `group/layer flex items-center gap-0.5 rounded-lg border border-transparent pr-1 ${picked ? 'bg-muted' : 'hover:bg-muted/50'} ${lifted ? 'border-border bg-muted shadow-lg' : ''}`

export function Handle({ movable, ...handlers }: HTMLAttributes<HTMLSpanElement> & { movable: boolean }) {
  return (
    <span
      aria-hidden="true"
      data-testid="handle"
      className={`flex h-12 w-5 shrink-0 touch-none items-center justify-center text-muted-foreground ${movable ? 'cursor-grab active:cursor-grabbing' : 'invisible'}`}
      {...handlers}
    >
      <GripVerticalIcon className="size-4" />
    </span>
  )
}

export function Eye({ title, hidden, disabled, onClick }: { title: string; hidden: boolean; disabled: boolean; onClick(): void }) {
  return (
    <IconButton
      label={`${hidden ? 'Show' : 'Hide'} ${title}`}
      hint={hidden ? 'Show' : 'Hide'}
      size="icon-xs"
      className="size-8 pointer-coarse:size-11"
      disabled={disabled}
      onClick={onClick}
    >
      {hidden ? <EyeOffIcon /> : <EyeIcon />}
    </IconButton>
  )
}

interface MenuProps {
  title: string
  disabled: boolean
  full: boolean
  top: boolean
  bottom: boolean
  only: boolean
  /** Absent for a row that goes by what it holds. */
  onRename?: () => void
  onDuplicate(): void
  onUp(): void
  onDown(): void
  onDelete(): void
}

export function RowMenu({ title, disabled, full, top, bottom, only, onRename, onDuplicate, onUp, onDown, onDelete }: MenuProps) {
  // The name's field takes the focus, which the menu would give back to its button.
  const renames = useRef(false)
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button variant="ghost" size="icon-xs" aria-label={`${title} menu`} disabled={disabled} className="size-8 pointer-coarse:size-11" />}
        onClick={() => (renames.current = false)}
      >
        <EllipsisVerticalIcon />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" finalFocus={() => !renames.current}>
        {onRename && (
          <DropdownMenuItem
            onClick={() => {
              renames.current = true
              onRename()
            }}
          >
            Rename
          </DropdownMenuItem>
        )}
        <DropdownMenuItem disabled={full} onClick={onDuplicate}>
          Duplicate
        </DropdownMenuItem>
        <DropdownMenuItem disabled={top} onClick={onUp}>
          Move up
        </DropdownMenuItem>
        <DropdownMenuItem disabled={bottom} onClick={onDown}>
          Move down
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem disabled={only} onClick={onDelete}>
          Delete
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
