import { CirclePlayIcon, DownloadIcon, LoaderCircleIcon, UploadIcon } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { registry } from '../../effects'
import type { Recipe } from '../../engine'
import { exportSize } from '../../export'
import { motions } from '../../looks'
import { paint, type Picture } from '../bitmaps'
import { needsMask } from '../catalog'
import { aspects, reshaped, type FrameAspect } from '../frame/crop'
import { turnedPicture, turnedSize } from '../frame/turn'
import { AdjustSection } from '../inspector/AdjustSection'
import { LookColors } from '../inspector/ColorSetting'
import { EffectSettings } from '../inspector/EffectSettings'
import { Field } from '../inspector/Field'
import { Group } from '../inspector/Group'
import { SearchSelect } from '../inspector/SearchSelect'
import { SelectSetting } from '../inspector/SelectSetting'
import { SwitchSetting } from '../inspector/SwitchSetting'
import { MotionSettings } from '../motion/MotionSettings'
import { moves, readyMade } from '../motion/recipe'
import { sectionProps, useBranch, useFlow } from './context'
import { offers, type FlowNode } from './graph'
import { MergeWithItems, StyleItems, Submenu } from './menus'
import { NodeCard } from './NodeCard'
import { NodeItems } from './NodeItems'

type Of<T extends FlowNode['type']> = FlowNode & { type: T }

export function Painted({ picture, label, className, attach }: { picture: Picture; label: string; className: string; attach?: (canvas: HTMLCanvasElement) => () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => attach?.(canvas.current!), [attach])
  useEffect(() => {
    // One that was let go has no size, and what the canvas shows of it stays.
    if (picture.width) paint(canvas.current!, picture)
  }, [picture])
  return <canvas ref={canvas} role="img" aria-label={label} className={className} />
}

export function PhotoNode() {
  const flow = useFlow()
  const { photo, small, cutout, frame, turn, disabled } = flow
  const size = photo ? turnedSize(photo.image, turn) : undefined
  return (
    <NodeCard title="Photo" output>
      <Group>
        {small && <Painted picture={turnedPicture(small.image, small.turn)} label="Photo" className="h-28 w-full rounded-md object-contain" />}
        {flow.name && (
          <p className="truncate text-xs text-muted-foreground" title={flow.name}>
            {flow.name}
          </p>
        )}
        <Button variant="outline" onClick={flow.onOpen}>
          <UploadIcon />
          Open photo
        </Button>
        <SwitchSetting label="Cut out person" checked={cutout.transparent || cutout.on} disabled={disabled || cutout.transparent} onChange={cutout.set} />
        <SelectSetting
          label="Aspect ratio"
          value={frame?.aspect ?? 'original'}
          options={aspects}
          disabled={disabled}
          onChange={(aspect) => size && flow.onFrame(reshaped(frame, size, aspect as FrameAspect))}
        />
      </Group>
    </NodeCard>
  )
}

export function AdjustNode({ node }: { node: Of<'adjust'> }) {
  const flow = useFlow()
  const recipe = flow.branches.list[0]!.recipe
  const shared = { ...recipe, adjust: node.adjust, faceDetail: node.faceDetail }
  return (
    <NodeCard
      title="Adjust"
      input
      output
      menu={
        <Submenu label="New branch">
          <StyleItems onChoose={flow.addBranch} />
        </Submenu>
      }
    >
      <AdjustSection {...sectionProps(flow, shared, undefined)} faces={flow.faces} />
    </NodeCard>
  )
}

export function EffectNode({ node }: { node: Of<'effect'> }) {
  const { flow, recipe, name } = useBranch(node.branch)
  const effect = registry.post.find(({ id }) => id === node.step.id)!
  const free = offers(recipe).effects
  const choices = registry.post
    .filter(({ id }) => id === effect.id || (free.includes(id) && (flow.cutout.has || !needsMask(id))))
    .map(({ id, label }) => ({ value: id, label }))
  const shared = sectionProps(flow, recipe, node.branch)
  return (
    <NodeCard
      title={effect.label}
      branch={{ id: node.branch, name }}
      input
      output
      menu={<NodeItems node={node} label="Delete effect" />}
    >
      <LookColors value={[recipe.color.background, recipe.color.ink]}>
        <Group>
          <Field
            label="Effect"
            disabled={flow.disabled}
            value={<SearchSelect label="Effect" value={effect.id} groups={[{ label: '', items: choices }]} disabled={flow.disabled || node.off === true} className="max-w-40 text-xs" onChange={(id) => flow.replaceEffect(node.branch, effect.id, id)} />}
          />
          <Field
            label="Bypass"
            value={<Switch aria-label="Bypass" checked={node.off === true} disabled={flow.disabled} onCheckedChange={(off) => flow.step(node.branch, effect.id, off ? 'off' : 'on')} />}
          />
          {!node.off && <EffectSettings effect={effect} step={node.step} {...shared} />}
          {flow.noted === node.id && (
            <p role="status" className="text-xs text-muted-foreground">
              Effects run in a fixed order.
            </p>
          )}
        </Group>
      </LookColors>
    </NodeCard>
  )
}

/**
 * How one branch moves, put away until asked for: the card is long with it. Its button shares a row
 * with `children`, so that the closed card is no taller for it.
 */
function BranchMotion({ branch, recipe, children }: { branch: number; recipe: Recipe; children: ReactNode }) {
  const flow = useFlow()
  const [open, setOpen] = useState(false)
  const source = flow.branches.list.find(({ id }) => id === branch)!.source.id
  const chosen = moves(recipe) ? (readyMade(recipe, source)?.id ?? 'custom') : 'none'
  const choices = [
    { value: 'none', label: 'None' },
    ...motions.map(({ id, name }) => ({ value: id, label: name })),
    ...(chosen === 'custom' ? [{ value: 'custom', label: 'Set by hand' }] : []),
  ]
  return (
    <>
      <div className="grid grid-cols-2 gap-2">
        <Button variant="outline" aria-expanded={open} onClick={() => setOpen(!open)}>
          <CirclePlayIcon />
          Motion
        </Button>
        {children}
      </div>
      {open && (
        <div className="-mx-4 flex flex-col border-y">
          <div className="px-4 pt-3">
            <SelectSetting
              label="Ready-made"
              value={chosen}
              options={choices}
              disabled={flow.disabled}
              onChange={(id) => id !== 'custom' && flow.chooseMotion(branch, id === 'none' ? undefined : id)}
            />
          </div>
          <MotionSettings {...sectionProps(flow, recipe, branch)} onStarted={flow.onStarted} />
        </div>
      )}
    </>
  )
}

/** The finished picture of a branch or a merge, at the size it exports at, with its spinner and its failure. */
export function PreviewBox({ id, name, className = 'max-h-60' }: { id: number; name: string; className?: string }) {
  const flow = useFlow()
  const { photo, previews, attach } = flow
  const show = useCallback((canvas: HTMLCanvasElement) => attach(id, canvas), [attach, id])
  const preview = previews.get(id)
  const size = photo && exportSize('original', photo)
  const busy = !preview || preview.busy
  return (
    <>
      {size && (
        // As large before the first picture as with it, so that the card keeps its height.
        <div data-testid="preview" aria-busy={busy} className={`relative w-full overflow-hidden rounded-md ${className}`} style={{ aspectRatio: `${size.width} / ${size.height}` }}>
          {preview?.picture && <Painted picture={preview.picture} label={`Preview, ${name}`} className="absolute inset-0 size-full object-contain" attach={show} />}
          {/* Late over a picture, so that quick changes do not make it flicker. */}
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute inset-0 flex items-center justify-center bg-card/70 transition-opacity duration-150 ${busy ? 'opacity-100 delay-150' : 'opacity-0'}`}
          >
            {busy && <LoaderCircleIcon className="size-6 animate-spin text-muted-foreground" />}
          </div>
        </div>
      )}
      {preview?.problem && (
        <div className="flex flex-col items-start gap-2">
          <p role="alert" className="text-xs text-destructive">
            The preview could not be drawn. {preview.problem}
          </p>
          {!preview.refused && (
            <Button variant="outline" onClick={() => flow.retry(id)}>
              Try again
            </Button>
          )}
        </div>
      )}
    </>
  )
}

export function PictureSize() {
  const { photo } = useFlow()
  const size = photo && exportSize('original', photo)
  return (
    size && (
      <p className="text-xs text-muted-foreground tabular-nums">
        {size.width} × {size.height} pixels
      </p>
    )
  )
}

export function OutputNode({ node }: { node: Of<'output'> }) {
  const { flow, name, recipe } = useBranch(node.branch)
  return (
    <NodeCard
      title="Output"
      branch={{ id: node.branch, name }}
      input
      output
      menu={
        <>
          <Submenu label="Merge with">
            <MergeWithItems from={node.branch} />
          </Submenu>
          <NodeItems node={node} label="Delete branch" />
        </>
      }
    >
      <Group>
        <PreviewBox id={node.branch} name={name} />
        <PictureSize />
        <BranchMotion branch={node.branch} recipe={recipe}>
          <Button variant="outline" disabled={!flow.onExport} onClick={() => flow.exportNode(node.branch)}>
            <DownloadIcon />
            Export
          </Button>
        </BranchMotion>
      </Group>
    </NodeCard>
  )
}
