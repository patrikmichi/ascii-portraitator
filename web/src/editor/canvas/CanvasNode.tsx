import { Handle, Position, useUpdateNodeInternals, type Node, type NodeProps } from '@xyflow/react'
import { DownloadIcon, EllipsisIcon } from 'lucide-react'
import { memo, useContext, useEffect } from 'react'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { outputOf, type GraphNode, type NodeOf, type PortType } from '../../engine'
import { uncutNotice } from '../../export'
import { CardContext } from './context'
import { portName } from './describe'
import { portsOf } from './edit'
import { cardWidth } from './layout'
import { CompareBox, PreviewBox, usePreview } from './PreviewBox'

export type CardData = { node: GraphNode; name: string; output: boolean; chosen: boolean }
export type CardNode = Node<CardData, 'card'>

/** How each type of wire is called; its shape on the port is in the style sheet. */
export const portLabels: Record<PortType, string> = { picture: 'picture', mask: 'mask' }

/** What a port's row says beside its name. */
function summary(node: GraphNode, port: string): string | undefined {
  if (node.type !== 'merge') return
  const [kind, at] = port.split('.')
  const input = node.inputs[Number(at)]
  if (kind !== 'inputs' || !input?.from) return
  return `${Number(at) ? `${input.blend.replace('-', ' ')}, ` : ''}${Math.round(input.opacity * 100)}%`
}

/** Nodes whose one picture can be the photo's at a press. */
const takesPhoto = (node: GraphNode) => 'input' in node ? node.input === undefined && node.type !== 'mask' : ['text', 'adjust', 'style', 'effect', 'preview', 'export'].includes(node.type)

function Body({ node, name }: { node: GraphNode; name: string }) {
  const { need } = usePreview(node.id)
  if (node.type === 'compare') return <CompareBox left={node.inputs[0]} right={node.inputs[1]} at={node.at} need={need} name={name} />
  return <PreviewBox id={node.id} name={name} />
}

/** On a mask of the person or the background while the photo has no cutout: what that does, and the cutout. */
export function Uncut({ node }: { node: NodeOf<'mask'> }) {
  const { uncut, disabled } = useContext(CardContext)!
  const notice = uncut && uncutNotice(node, 'this mask')
  if (!notice) return null
  return (
    <>
      <p role="status" className="text-xs text-muted-foreground">
        {uncut.running ? 'Cutting out the person…' : uncut.start ? notice : `No person was found. ${notice}`}
      </p>
      {uncut.start && (
        <Button variant="outline" className="nodrag nopan nokey" disabled={disabled} onClick={uncut.start}>
          Cut out the person
        </Button>
      )}
    </>
  )
}

function Card({ data: { node, name, output, chosen } }: NodeProps<CardNode>) {
  const { actions, disabled } = useContext(CardContext)!
  const ports = portsOf(node)
  const gives = outputOf(node.type)
  const update = useUpdateNodeInternals()
  // Ports that come or go move the others, which the wires have to follow.
  useEffect(() => update(node.id), [ports.length, node.id, update])
  return (
    <div className={`rounded-xl border bg-card text-card-foreground shadow-md ${output ? 'border-ring' : ''}`} style={{ width: cardWidth }}>
      <div className="relative flex h-10 items-center gap-2 border-b pr-2 pl-3 pointer-coarse:h-12">
        {/* Marks stand under the title, in a header of one height, so that moving one moves no card. */}
        <div className="flex min-w-0 flex-col">
          <h3 className="truncate text-sm leading-5 font-semibold" title={name}>
            {name}
          </h3>
          {(output || chosen) && (
            <div className="flex gap-1 text-xs">
              {output && <span className="rounded-sm bg-muted px-1">Shown</span>}
              {chosen && <span className="rounded-sm bg-muted px-1">In Studio</span>}
            </div>
          )}
        </div>
        <div className="nodrag nopan nokey ml-auto">
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="ghost" size="icon-xs" aria-label={`${name} menu`} className="pointer-coarse:size-11" />}>
              <EllipsisIcon />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {(gives === 'picture' || node.type === 'preview' || node.type === 'export') && (
                <DropdownMenuItem disabled={disabled || output} onClick={() => actions.show(node.id)}>
                  Show in Studio
                </DropdownMenuItem>
              )}
              {node.type === 'style' && (
                <DropdownMenuItem disabled={disabled || chosen} onClick={() => actions.edit(node.id)}>
                  Edit in Studio
                </DropdownMenuItem>
              )}
              <DropdownMenuItem onClick={() => actions.copy(node.id)}>Copy</DropdownMenuItem>
              <DropdownMenuItem disabled={disabled} onClick={() => actions.duplicate(node.id)}>
                Duplicate
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem disabled={disabled} onClick={() => actions.remove(node.id)}>
                Delete
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        {gives && <Handle type="source" id="out" position={Position.Right} className={`port-${gives}`} title={`Gives a ${portLabels[gives]}`} />}
      </div>
      {ports.length > 0 && (
        <ul className="border-b py-1">
          {ports.map(({ id, type }) => (
            <li key={id} className="relative flex h-6 items-center justify-between gap-2 px-3 text-xs pointer-coarse:h-9">
              <Handle type="target" id={id} position={Position.Left} className={`port-${type}`} title={`${portName(node, id)}, takes a ${portLabels[type]}`} />
              <span className="text-muted-foreground">{portName(node, id)}</span>
              <span className="truncate">{summary(node, id)}</span>
              {node.type === 'effect' && (
                <Switch size="sm" className="nodrag nopan nokey pointer-coarse:after:-inset-x-3 pointer-coarse:after:-inset-y-4" aria-label={`${name} on`} checked={!node.off} disabled={disabled} onCheckedChange={() => actions.toggle(node.id)} />
              )}
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-col gap-2 p-2">
        <Body node={node} name={name} />
        {node.type === 'mask' && <Uncut node={node} />}
        {node.type === 'photo' && (
          <Button variant="outline" className="nodrag nopan" disabled={disabled} onClick={actions.openPhoto}>
            Open photo
          </Button>
        )}
        {takesPhoto(node) && (
          <Button variant="outline" className="nodrag nopan" disabled={disabled} onClick={() => actions.wirePhoto(node.id)}>
            Use the photo
          </Button>
        )}
        {node.type === 'export' && (
          <Button variant="outline" className="nodrag nopan" disabled={disabled || node.input === undefined} onClick={() => actions.exportNode(node.id)}>
            <DownloadIcon />
            Export
          </Button>
        )}
      </div>
    </div>
  )
}

/** The library tells a card of every move of its own, which shows nothing of where it stands. */
export const CanvasNode = memo(Card, (one, other) => one.data === other.data)
