import { Handle, Position } from '@xyflow/react'
import { EllipsisIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useFlow } from './context'
import { nodeWidth } from './layout'

interface Props {
  title: string
  /** The branch the node is of, with its name. Absent for what all branches share. */
  branch?: { id: number; name: string; layer?: number | undefined } | undefined
  /** The items of the node's menu, one for everything that can be dragged from it. */
  menu?: ReactNode
  /** What a node of a merge is called beside its title. */
  merge?: { id: number; name: string } | undefined
  /** Inputs that are told apart. */
  handles?: ReactNode
  /** Whether connections come in and go out. */
  input?: boolean
  output?: boolean
  children: ReactNode
}

/** A node as a card. Its header drags it; what is below takes the pointer and the keys itself. */
export function NodeCard({ title, branch, merge, menu, handles, input, output, children }: Props) {
  const flow = useFlow()
  const chosen = branch && flow.branches.list.length > 1 && flow.branches.selected === branch.id
  const select = branch ? () => flow.select(branch.id, branch.layer) : merge ? () => flow.show(merge.id) : undefined
  const of = branch ?? merge
  return (
    <div className={`rounded-xl border bg-card text-card-foreground shadow-md ${chosen ? 'border-foreground/60' : ''}`} style={{ width: nodeWidth }}>
      {input && <Handle type="target" position={Position.Left} />}
      {handles}
      <div className="flex h-10 items-center gap-2 border-b pr-2 pl-3">
        <h3 className="truncate text-sm font-semibold">{title}</h3>
        {of && <span className="shrink-0 text-xs text-muted-foreground">{of.name}</span>}
        {menu && (
          <div className="nodrag nopan nokey ml-auto">
            <DropdownMenu>
              <DropdownMenuTrigger render={<Button variant="ghost" size="icon-xs" aria-label={`${title} menu${of ? `, ${of.name}` : ''}`} />}>
                <EllipsisIcon />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">{menu}</DropdownMenuContent>
            </DropdownMenu>
          </div>
        )}
      </div>
      {/* A press or a focus in the settings shows their branch in Studio. */}
      <div className="nodrag nopan nowheel nokey max-h-96 cursor-auto overflow-y-auto" onPointerDownCapture={select} onFocusCapture={select}>
        {children}
      </div>
      {output && <Handle type="source" position={Position.Right} />}
    </div>
  )
}
