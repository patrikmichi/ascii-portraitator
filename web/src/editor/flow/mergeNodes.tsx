/** The nodes of a merge: the merge itself, its mask, its effects and its finished picture. */
import { Handle, Position } from '@xyflow/react'
import { ArrowUpDownIcon, DownloadIcon, PlusIcon, Trash2Icon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DropdownMenuItem, DropdownMenuSeparator } from '@/components/ui/dropdown-menu'
import { Switch } from '@/components/ui/switch'
import { registry } from '../../effects'
import { maskSources, usualSoftness, type MaskSource, type MergeMask } from '../../engine'
import { EffectSettings } from '../inspector/EffectSettings'
import { Field } from '../inspector/Field'
import { Group } from '../inspector/Group'
import { NumberSetting } from '../inspector/NumberSetting'
import { SelectSetting } from '../inspector/SelectSetting'
import { SwitchSetting } from '../inspector/SwitchSetting'
import { blendOptions } from '../layers/blends'
import type { Merge } from './branches'
import { mergeSectionProps, useFlow, type Flow } from './context'
import type { FlowNode } from './graph'
import { MaskPainter } from './MaskPainter'
import { MergeEffectItems, MergeWithItems, nodeLabel, Submenu } from './menus'
import { mergeById, mergeEffect, mergeName, nodeIds, refusedInput, rewired, setMerge, swapped } from './merges'
import { NodeCard } from './NodeCard'
import { PictureSize, PreviewBox } from './nodes'

type Of<T extends FlowNode['type']> = FlowNode & { type: T }

/** The merge of a node, and what its card is called. */
function useMerge(id: number) {
  const flow = useFlow()
  const merge = mergeById(flow.branches, id)!
  return { flow, merge, card: { id, name: mergeName(flow.branches.merges!.indexOf(merge)) } }
}

const addedMask: MergeMask = { source: 'person', invert: false, softness: 0 }

/** What a merge offers from any of its nodes. */
function MergeItems({ node }: { node: Of<'merge' | 'mask' | 'merge-effect' | 'result'> }) {
  const flow = useFlow()
  const merge = mergeById(flow.branches, node.merge)!
  const change = (mask: MergeMask | null) => flow.merge((now) => setMerge(now, node.merge, { mask }))
  return (
    <>
      <Submenu label="Add effect">
        <MergeEffectItems merge={node.merge} />
      </Submenu>
      {node.type === 'merge' && (
        <>
          <DropdownMenuItem onClick={() => flow.merge((now) => swapped(now, node.merge))}>
            <ArrowUpDownIcon />
            Swap inputs
          </DropdownMenuItem>
          {!merge.mask && (
            <DropdownMenuItem onClick={() => change(addedMask)}>
              <PlusIcon />
              Add mask
            </DropdownMenuItem>
          )}
        </>
      )}
      <DropdownMenuSeparator />
      {(node.type === 'mask' || node.type === 'merge-effect') && (
        <DropdownMenuItem onClick={() => flow.remove(node.id)}>
          <Trash2Icon />
          {node.type === 'mask' ? 'Delete mask' : 'Delete effect'}
        </DropdownMenuItem>
      )}
      {(node.type === 'merge' || node.type === 'result') && (
        <DropdownMenuItem onClick={() => flow.remove(node.id)}>
          <Trash2Icon />
          Delete merge
        </DropdownMenuItem>
      )}
    </>
  )
}

/** One input of a merge, chosen as it is dragged: with its picture above. */
function Input({ flow, merge, slot, label }: { flow: Flow; merge: Merge; slot: 0 | 1; label: string }) {
  const from = merge.inputs[slot]
  return (
    <>
      <PreviewBox id={from} name={nodeLabel(flow.branches, from)} className="max-h-32" />
      <SelectSetting
        label={label}
        value={String(from)}
        options={nodeIds(flow.branches).map((id) => ({
          value: String(id),
          label: nodeLabel(flow.branches, id),
          disabled: id !== from && refusedInput(flow.branches, merge.id, slot, id) !== undefined,
        }))}
        disabled={flow.disabled}
        onChange={(id) => flow.merge((now) => rewired(now, merge.id, slot, Number(id)))}
      />
    </>
  )
}

const handles = (masked: boolean) => (
  <>
    <Handle type="target" position={Position.Left} id="first" title="Bottom input" style={{ top: 96 }} />
    <Handle type="target" position={Position.Left} id="second" title="Top input" style={{ top: 160 }} />
    {masked && <Handle type="target" position={Position.Left} id="mask" isConnectable={false} style={{ top: 224 }} />}
  </>
)

export function MergeNode({ node }: { node: Of<'merge'> }) {
  const { flow, merge, card } = useMerge(node.merge)
  return (
    <NodeCard title="Merge" merge={card} handles={handles(merge.mask !== undefined)} output menu={<MergeItems node={node} />}>
      <Group>
        <Input flow={flow} merge={merge} slot={0} label="Bottom" />
        <Input flow={flow} merge={merge} slot={1} label="On top" />
        <Button variant="outline" disabled={flow.disabled} onClick={() => flow.merge((now) => swapped(now, merge.id))}>
          <ArrowUpDownIcon />
          Swap
        </Button>
        <SelectSetting
          label="Blend"
          value={merge.blend}
          initial="normal"
          options={blendOptions}
          disabled={flow.disabled}
          onChange={(blend) => flow.merge((now) => setMerge(now, merge.id, { blend: blend as Merge['blend'] }))}
        />
        <NumberSetting
          label="Opacity"
          id="opacity"
          value={merge.opacity}
          initial={1}
          min={0}
          max={1}
          step={0.01}
          disabled={flow.disabled}
          onChange={(opacity, transient) => flow.merge((now) => setMerge(now, merge.id, { opacity }), transient)}
          onCommit={flow.commit}
        />
        {!merge.mask && (
          <Button variant="outline" disabled={flow.disabled} onClick={() => flow.merge((now) => setMerge(now, merge.id, { mask: addedMask }))}>
            <PlusIcon />
            Add mask
          </Button>
        )}
      </Group>
    </NodeCard>
  )
}

const sourceName: Record<MaskSource, string> = {
  person: 'Person',
  background: 'Background',
  light: 'Light areas',
  dark: 'Dark areas',
  gradient: 'Gradient',
  shape: 'Painted shape',
}

/** A mask of another source, turned over or not as the one before. */
const ofSource = (source: MaskSource, { invert }: MergeMask): MergeMask => ({
  source,
  invert,
  softness: usualSoftness[source],
  ...(source === 'gradient' && { angle: 90, shape: 'linear' }),
  ...(source === 'shape' && { strokes: [] }),
})

/** What a mask does without the cutout it is made of. */
function missing({ source, invert }: MergeMask): string | undefined {
  if (source !== 'person' && source !== 'background') return
  const all = (source === 'person') !== invert
  return `The photo is not cut out, so this mask ${all ? 'covers everything: the top input shows everywhere' : 'covers nothing: the top input does not show'}.`
}

export function MaskNode({ node }: { node: Of<'mask'> }) {
  const { flow, merge, card } = useMerge(node.merge)
  const mask = merge.mask!
  const change = (part: Partial<MergeMask>, transient?: boolean) =>
    flow.merge((now) => setMerge(now, merge.id, { mask: { ...mergeById(now, merge.id)!.mask!, ...part } }), transient)
  const without = !flow.cutout.has && missing(mask)
  return (
    <NodeCard title="Mask" merge={card} output menu={<MergeItems node={node} />}>
      <Group>
        <SelectSetting
          label="Shows the top input on"
          value={mask.source}
          options={maskSources.map((value) => ({ value, label: sourceName[value] }))}
          disabled={flow.disabled}
          onChange={(source) => source !== mask.source && flow.merge((now) => setMerge(now, merge.id, { mask: ofSource(source as MaskSource, mask) }))}
        />
        {without && (
          <p role="status" className="text-xs text-muted-foreground">
            {without}
          </p>
        )}
        <SwitchSetting label="Invert" checked={mask.invert} disabled={flow.disabled} onChange={(invert) => change({ invert })} />
        <NumberSetting
          label="Softness"
          id="softness"
          value={mask.softness}
          initial={usualSoftness[mask.source]}
          min={0}
          max={1}
          step={0.01}
          disabled={flow.disabled}
          onChange={(softness, transient) => change({ softness }, transient)}
          onCommit={flow.commit}
        />
        {mask.source === 'gradient' && (
          <>
            <SelectSetting
              label="Shape"
              value={mask.shape ?? 'linear'}
              options={[
                { value: 'linear', label: 'Linear' },
                { value: 'radial', label: 'Radial' },
              ]}
              disabled={flow.disabled}
              onChange={(shape) => change({ shape: shape as 'linear' | 'radial' })}
            />
            {mask.shape !== 'radial' && (
              <NumberSetting
                label="Angle"
                id="angle"
                value={mask.angle ?? 90}
                initial={90}
                min={0}
                max={360}
                step={1}
                disabled={flow.disabled}
                onChange={(angle, transient) => change({ angle }, transient)}
                onCommit={flow.commit}
              />
            )}
          </>
        )}
        {mask.source === 'shape' && <MaskPainter merge={merge.id} strokes={mask.strokes ?? []} name={card.name} onChange={(strokes) => change({ strokes })} />}
      </Group>
    </NodeCard>
  )
}

export function MergeEffectNode({ node }: { node: Of<'merge-effect'> }) {
  const { flow, merge, card } = useMerge(node.merge)
  const effect = registry.post.find(({ id }) => id === node.step.id)!
  return (
    <NodeCard title={effect.label} merge={card} input output menu={<MergeItems node={node} />}>
      <Group>
        <Field
          label="Bypass"
          value={
            <Switch
              aria-label="Bypass"
              checked={node.off === true}
              disabled={flow.disabled}
              onCheckedChange={(off) => flow.merge((now) => mergeEffect(now, merge.id, effect.id, off ? 'off' : 'on'))}
            />
          }
        />
        {!node.off && <EffectSettings effect={effect} step={node.step} {...mergeSectionProps(flow, merge, effect.id)} />}
        {flow.noted === node.id && (
          <p role="status" className="text-xs text-muted-foreground">
            Effects run in a fixed order.
          </p>
        )}
      </Group>
    </NodeCard>
  )
}

export function ResultNode({ node }: { node: Of<'result'> }) {
  const { flow, card } = useMerge(node.merge)
  return (
    <NodeCard
      title="Output"
      merge={card}
      input
      output
      menu={
        <>
          <Submenu label="Merge with">
            <MergeWithItems from={node.merge} />
          </Submenu>
          <MergeItems node={node} />
        </>
      }
    >
      <Group>
        <PreviewBox id={node.merge} name={card.name} />
        <PictureSize />
        <Button variant="outline" disabled={!flow.onExport} onClick={() => flow.exportNode(node.merge)}>
          <DownloadIcon />
          Export
        </Button>
      </Group>
    </NodeCard>
  )
}
