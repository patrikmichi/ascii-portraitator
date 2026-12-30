/** The menu items of the nodes: what can be done by dragging, done by choosing. */
import { Trash2Icon } from 'lucide-react'
import { DropdownMenuItem, DropdownMenuSeparator } from '@/components/ui/dropdown-menu'
import { branchName } from './branches'
import { useBranch } from './context'
import type { FlowNode } from './graph'
import { EffectItems, Submenu } from './menus'
import { joining, removal } from './rules'

/** Puts the style or text of a node into another branch as well. */
function JoinItems({ node }: { node: FlowNode & { type: 'style' | 'text'; branch: number } }) {
  const { flow } = useBranch(node.branch)
  const { graph } = flow
  return flow.branches.list.map(({ id }, index) => {
    const join = joining(graph, flow.branches, node.id, `${id}:output`)
    return (
      join && (
        <DropdownMenuItem key={id} onClick={() => flow.join(join)}>
          Add as a layer of {branchName(index).toLowerCase()}
        </DropdownMenuItem>
      )
    )
  })
}

/** `label` names the deleting, which a node that goes by itself does not offer. */
export function NodeItems({ node, label }: { node: FlowNode & { branch: number }; label?: string }) {
  const { flow } = useBranch(node.branch)
  const deletes = removal(flow.graph, flow.branches, node.id)
  return (
    <>
      {node.type !== 'text' && (
        <Submenu label="Add effect">
          <EffectItems branch={node.branch} after={node.id} />
        </Submenu>
      )}
      {(node.type === 'style' || node.type === 'text') && <JoinItems node={node} />}
      {label && (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuItem disabled={!deletes} onClick={() => flow.remove(node.id)}>
            <Trash2Icon />
            {label}
          </DropdownMenuItem>
        </>
      )}
    </>
  )
}
