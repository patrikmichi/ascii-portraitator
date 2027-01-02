/** The settings of one node, with Studio's own controls wherever Studio has the setting. */
import { ArrowDownIcon, ArrowUpIcon, CopyPlusIcon, DownloadIcon, Trash2Icon, UploadIcon, XIcon } from 'lucide-react'
import { useContext, useRef, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { parseRecipe, registry } from '../../effects'
import {
  loopSeconds,
  maskSources,
  mostInputs,
  outputOf,
  usualSoftness,
  type Bitmap,
  type Blend,
  type Graph,
  type GraphNode,
  type MaskSource,
  type NodeOf,
  type Recipe,
} from '../../engine'
import { PictureError } from '../../bitmap'
import { exportSize } from '../../export'
import { BackgroundSettings, backgrounds } from '../background/BackgroundSettings'
import { stepOf, withStyle } from '../catalog'
import { AdjustSection } from '../inspector/AdjustSection'
import { ColorSection } from '../inspector/ColorSection'
import { LookColors } from '../inspector/ColorSetting'
import type { SectionProps } from '../inspector/context'
import { EffectSettings } from '../inspector/EffectSettings'
import { Field } from '../inspector/Field'
import { Group, GroupHeading } from '../inspector/Group'
import { NumberSetting } from '../inspector/NumberSetting'
import { PadPhoto, PointSetting } from '../inspector/PointSetting'
import { SearchSelect } from '../inspector/SearchSelect'
import { SelectSetting } from '../inspector/SelectSetting'
import { styleChoices } from '../inspector/styleChoices'
import { StyleSection } from '../inspector/StyleSection'
import { Swatches } from '../inspector/Swatches'
import { SwitchSetting } from '../inspector/SwitchSetting'
import { percent } from '../inspector/units'
import { retimed } from '../document/lens'
import { switched } from './changes'
import { blendOptions } from '../layers/blends'
import { MotionSettings } from '../motion/MotionSettings'
import { rateParam, secondsOf, withMotion } from '../motion/recipe'
import type { EditorPhoto } from '../photo'
import { TextSettings } from '../text/TextSettings'
import { Uncut } from './CanvasNode'
import { CardContext } from './context'
import { effectName, portName } from './describe'
import { connectByHand, disconnect, portsOf, refusal, swapInputs, update } from './edit'
import { MaskPainter } from './MaskPainter'
import { adjustRecipe, effectRecipe, styleFields, styleOf, styleRecipe, textRecipe } from './nodeRecipes'
import { usePreview } from './PreviewBox'

export interface Backdrop {
  choose(): void
  remove(): void
}

export interface SettingsProps {
  graph: Graph
  id: string
  names: ReadonlyMap<string, string>
  photo: EditorPhoto
  pictures: Readonly<Record<string, Bitmap>>
  disabled: boolean
  /** The graph as it is now, which may be ahead of what was last drawn. */
  latest(): Graph
  change(graph: Graph, transient?: boolean): void
  commit(): void
  onAddPicture(file: File): Promise<string>
  /** The background picture of your own, which every node that shows one shares. */
  backdrop: Backdrop
  /** Something was set moving by hand. */
  onStarted(): void
  onExport(): void
  onDuplicate(): void
  onDelete(): void
  /** Where the settings lie over the canvas, puts them away. */
  onClose?: (() => void) | undefined
}

type Of<T extends GraphNode['type']> = SettingsProps & { node: NodeOf<T> }

const nodeIn = <T extends GraphNode['type']>(graph: Graph, id: string) => graph.nodes.find((node) => node.id === id) as NodeOf<T> | undefined

/** What a section of Studio gets, reading a node as a recipe and writing it back. */
function sections<T extends GraphNode['type']>(
  { id, latest, change, commit, disabled, photo }: Of<T>,
  node: NodeOf<T>,
  read: (node: NodeOf<T>) => Recipe,
  write: (graph: Graph, next: Recipe, node: NodeOf<T>) => Graph,
): SectionProps {
  return {
    recipe: read(node),
    cutout: photo.mask !== undefined,
    disabled,
    commit,
    change(updated, transient) {
      const graph = latest()
      const now = nodeIn<T>(graph, id)
      if (now) change(write(graph, updated(read(now)), now), transient)
    },
  }
}

/** Where each input comes from, which wires them by keyboard as dragging does by pointer. */
function From({ graph, id, names, port, label, disabled, change }: SettingsProps & { port: { id: string; type: string; from: string | undefined }; label: string }) {
  const sources = graph.nodes.filter((node) => node.id !== id && outputOf(node.type) === port.type)
  const refused = (from: string) => refusal(graph, { from, to: id, port: port.id })
  return (
    <SelectSetting
      list
      label={label}
      value={port.from ?? ''}
      options={[
        { value: '', label: 'Nothing' },
        ...sources.map((node) => ({ value: node.id, label: `${names.get(node.id)}${refused(node.id) ? ', would make a loop' : ''}`, disabled: refused(node.id) !== undefined })),
      ]}
      disabled={disabled}
      onChange={(from) => {
        if (!from) return change(disconnect(graph, { to: id, port: port.id }))
        const why = refused(from)
        if (why) return void toast(why, { id: 'wire' })
        change(connectByHand(graph, { from, to: id, port: port.id }))
      }}
    />
  )
}

function MergeSettings(props: Of<'merge'>) {
  const { graph, id, node, disabled, latest, change, commit } = props
  const ports = portsOf(node)
  const count = ports.length / 2
  const set = (at: number, part: { blend?: Blend; opacity?: number }, transient?: boolean) => {
    const now = nodeIn<'merge'>(latest(), id)!
    const inputs = Array.from({ length: Math.max(now.inputs.length, at + 1) }, (_, i) => now.inputs[i] ?? { blend: 'normal' as const, opacity: 1 })
    inputs[at] = { ...inputs[at]!, ...part }
    change(update<'merge'>(latest(), id, { inputs }), transient)
  }
  const move = (a: number, b: number) => change(swapInputs(latest(), id, a, b))
  return (
    <>
      {Array.from({ length: count }, (_, at) => {
        const input = node.inputs[at] ?? { blend: 'normal' as const, opacity: 1 }
        const [picture, mask] = [ports[at * 2]!, ports[at * 2 + 1]!]
        return (
          <Group key={at} title={`Input ${at + 1}${at === 0 ? ', at the bottom' : ''}`}>
            <From {...props} port={picture} label={`Input ${at + 1} from`} />
            {(input.from || input.mask) && (
              <>
                {at > 0 && (
                  <SelectSetting label={`Blend of input ${at + 1}`} value={input.blend} initial="normal" options={blendOptions} disabled={disabled} onChange={(blend) => set(at, { blend: blend as Blend })} />
                )}
                <NumberSetting
                  label={`Opacity of input ${at + 1}`}
                  unit={percent}
                  value={Math.round(input.opacity * 100)}
                  initial={100}
                  min={0}
                  max={100}
                  step={1}
                  integer
                  disabled={disabled}
                  onChange={(value, transient) => set(at, { opacity: value / 100 }, transient)}
                  onCommit={commit}
                />
              </>
            )}
            <From {...props} graph={graph} port={mask} label={`Mask ${at + 1} from`} />
            {(input.from || input.mask) && (
              <div className="flex gap-2">
                <Button variant="outline" className="flex-1" disabled={disabled || at === 0} onClick={() => move(at, at - 1)} aria-label={`Lower input ${at + 1}`}>
                  <ArrowDownIcon />
                  Lower
                </Button>
                <Button variant="outline" className="flex-1" disabled={disabled || at + 1 >= mostInputs || !node.inputs[at + 1]?.from} onClick={() => move(at, at + 1)} aria-label={`Raise input ${at + 1}`}>
                  <ArrowUpIcon />
                  Raise
                </Button>
              </div>
            )}
          </Group>
        )
      })}
    </>
  )
}

function StyleSettings(props: Of<'style'>) {
  const { node, photo, id } = props
  const [tab, setTab] = useState('settings')
  const section = sections(props, node, styleRecipe, (graph, next) => update<'style'>(graph, id, styleOf(next)))
  const { recipe, change, disabled } = section
  const own: Recipe = { ...recipe, ...styleFields(recipe.style.id, recipe.color) }
  const moving = sections(props, node, movingRecipe(props.graph), (graph, next) => {
    const { motion: _, ...still } = nodeIn<'style'>(graph, id)!
    const effects = next.motion?.effects
    const set = { ...graph, nodes: graph.nodes.map((each) => (each.id === id ? ({ ...still, ...styleOf(next), ...(effects?.length && { motion: effects }) } as GraphNode) : each)) }
    const seconds = secondsOf(next)
    return seconds === secondsOf(movingRecipe(graph)(nodeIn<'style'>(graph, id)!)) ? set : retimed(set, id, seconds)
  })
  const { problem } = usePreview(id)
  const { background, ink, accent } = recipe.color
  return (
    <LookColors value={accent ? [background, ink, accent] : [background, ink]}>
      <Group>
        <Field
          label="Style"
          disabled={disabled}
          value={<SearchSelect label="Style" value={recipe.style.id} groups={styleChoices} disabled={disabled} className="max-w-40 text-xs" onChange={(style) => change((now) => withStyle(now, style))} />}
        />
      </Group>
      <Tabs value={tab} onValueChange={(next) => setTab(next as string)}>
        <TabsList variant="line" aria-label="Style settings" className="justify-between gap-1 px-3 *:text-xs">
          <TabsTrigger value="settings">Settings</TabsTrigger>
          <TabsTrigger value="colors">Colors</TabsTrigger>
          <TabsTrigger value="background">Background</TabsTrigger>
          <TabsTrigger value="motion">Motion</TabsTrigger>
        </TabsList>
        <TabsContent value="settings">
          <StyleSection
            {...section}
            own={own}
            error={problem}
            bottom
            background={{ name: backgrounds.find(({ value }) => value === recipe.backdrop)!.label, waiting: false, onOpen: () => setTab('background') }}
          />
        </TabsContent>
        <TabsContent value="colors">
          <Group>
            <Swatches recipe={recipe} own={own} disabled={disabled} change={change} />
          </Group>
          <Group>
            <ColorSection {...section} />
          </Group>
        </TabsContent>
        <TabsContent value="motion">
          <MotionSettings {...moving} styleOnly onStarted={props.onStarted} />
        </TabsContent>
        <TabsContent value="background">
          <Group>
            <BackgroundSettings
              {...section}
              own={own}
              problem={undefined}
              picture={{
                chosen: photo.picture !== undefined,
                onChoose: props.backdrop.choose,
                onRemove: props.backdrop.remove,
              }}
            />
          </Group>
        </TabsContent>
      </Tabs>
    </LookColors>
  )
}

/** A style node as the recipe that the settings of its motion read, with the loop it moves in. */
const movingRecipe =
  (graph: Graph) =>
  (node: NodeOf<'style'>): Recipe =>
    withMotion(styleRecipe(node), node.seconds ?? graph.seconds ?? loopSeconds.default, node.motion ?? [])

function EffectNodeSettings(props: Of<'effect'>) {
  const { node, id, latest, change, disabled } = props
  const effect = registry.post.find((each) => each.id === node.effect)!
  const rate = rateParam(effect.params)
  const section = sections(props, node, effectRecipe, (graph, next) => {
    const step = next.post.find((each) => each.id === effect.id)
    return step ? update<'effect'>(graph, id, { scope: step.scope, params: step.params }) : graph
  })
  return (
    <Group>
      <SwitchSetting label="On" checked={!node.off} disabled={disabled} onChange={() => change(switched(latest(), id))} />
      <Field
        label="Effect"
        disabled={disabled}
        value={
          <SearchSelect
            label="Effect"
            value={effect.id}
            groups={[{ label: '', items: registry.post.map((each) => ({ value: each.id, label: effectName(each.id) })) }]}
            disabled={disabled}
            className="max-w-40 text-xs"
            onChange={(next) => {
              const { scope, params } = parseRecipe({ version: 1, style: { id: 'ascii' }, post: [{ id: next }] }).post[0]!
              change(update<'effect'>(latest(), id, { effect: next, scope, params }))
            }}
          />
        }
      />
      <EffectSettings {...section} effect={effect} step={section.recipe.post[0]!} />
      {rate && (
        <NumberSetting
          label="Speed"
          unit={{ suffix: '/s', scale: 1 }}
          value={node.params[rate.id] as number}
          initial={rate.default}
          min={0}
          max={rate.max}
          step={stepOf(rate)}
          disabled={disabled}
          onChange={(value, transient) => {
            const now = nodeIn<'effect'>(latest(), id)!
            change(update<'effect'>(latest(), id, { params: { ...now.params, [rate.id]: value } }), transient)
          }}
          onCommit={props.commit}
        />
      )}
    </Group>
  )
}

function AdjustSettings(props: Of<'adjust'>) {
  const { node, id, photo } = props
  const section = sections(props, node, adjustRecipe, (graph, { adjust, faceDetail }) => update<'adjust'>(graph, id, { adjust, faceDetail }))
  return <AdjustSection {...section} faces={photo.faces?.length} />
}

function TextNodeSettings(props: Of<'text'>) {
  const { node, id, photo } = props
  const section = sections(props, node, textRecipe, (graph, next) => (next.texts?.[0] ? update<'text'>(graph, id, { text: next.texts[0] }) : graph))
  const { width, height } = exportSize('original', photo)
  return <TextSettings {...section} index={0} text={node.text} shape={width / height} />
}

function ImageSettings({ node, id, pictures, disabled, latest, change, commit, onAddPicture }: Of<'image'>) {
  const file = useRef<HTMLInputElement>(null)
  const set = (part: Partial<NodeOf<'image'>>, transient?: boolean) => change(update<'image'>(latest(), id, part), transient)
  const names = Object.keys(pictures)
  return (
    <Group>
      <input
        ref={file}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        aria-label="Picture file"
        className="sr-only"
        tabIndex={-1}
        onChange={(event) => {
          const chosen = event.target.files?.[0]
          event.target.value = ''
          if (!chosen) return
          onAddPicture(chosen).then(
            (picture) => set({ picture }),
            (error) => {
              console.warn('The picture could not be added', error)
              toast(error instanceof PictureError ? error.message : 'This picture could not be added. Choose a PNG, JPEG or WebP.', { id: 'picture' })
            },
          )
        }}
      />
      <Button variant="outline" disabled={disabled} onClick={() => file.current!.click()}>
        <UploadIcon />
        Add a picture
      </Button>
      {names.length > 0 && (
        <SelectSetting
          label="Picture"
          value={node.picture ?? ''}
          options={names.map((name, i) => ({ value: name, label: `Picture ${i + 1}` }))}
          disabled={disabled}
          onChange={(picture) => set({ picture })}
        />
      )}
      <SelectSetting
        label="Fit"
        value={node.fit}
        options={[
          { value: 'cover', label: 'Fill' },
          { value: 'contain', label: 'Whole' },
        ]}
        disabled={disabled}
        onChange={(fit) => set({ fit: fit as 'cover' | 'contain' })}
      />
      <PointSetting label="Position" value={[node.x, node.y]} initial={[0.5, 0.5]} disabled={disabled} onChange={([x, y], transient) => set({ x, y }, transient)} onCommit={commit} />
      <NumberSetting
        label="Size"
        unit={percent}
        value={Math.round(node.size * 100)}
        initial={100}
        min={5}
        max={400}
        step={1}
        integer
        disabled={disabled}
        onChange={(size, transient) => set({ size: size / 100 }, transient)}
        onCommit={commit}
      />
    </Group>
  )
}

const sourceName: Record<MaskSource, string> = {
  person: 'The person',
  background: 'The background',
  light: 'Light areas',
  dark: 'Dark areas',
  gradient: 'A gradient',
  shape: 'A painted shape',
}

function MaskSettings({ node, id, graph, names, photo, disabled, latest, change, commit }: Of<'mask'>) {
  const set = (part: Partial<NodeOf<'mask'>>, transient?: boolean) => change(update<'mask'>(latest(), id, part), transient)
  /** A mask of another source starts anew, without what only the last one had. */
  const ofSource = (source: MaskSource) => {
    const { input } = node
    const fresh: NodeOf<'mask'> = { id, type: 'mask', ...(input && { input }), source, invert: node.invert, softness: usualSoftness[source] }
    change({ ...latest(), nodes: latest().nodes.map((each) => (each.id === id ? fresh : each)) })
  }
  // The shape is painted over the picture it is part of: the first merge that takes it, or the photo.
  const under = graph.nodes.find((each) => each.type === 'merge' && each.inputs.some((input) => input.mask === id)) ?? graph.nodes.find((each) => each.type === 'photo')
  const { picture } = usePreview(under?.id ?? id)
  const reads = node.source === 'light' || node.source === 'dark'
  return (
    <Group>
      <SelectSetting
        label="Shows its input on"
        value={node.source}
        options={maskSources.map((value) => ({ value, label: sourceName[value] }))}
        disabled={disabled}
        onChange={(source) => source !== node.source && ofSource(source as MaskSource)}
      />
      <Uncut node={node} />
      {reads && <p className="text-xs text-muted-foreground">Reads the picture wired into it, or the photo without one.</p>}
      <SwitchSetting label="Invert" checked={node.invert} disabled={disabled} onChange={(invert) => set({ invert })} />
      <NumberSetting
        label="Softness"
        id="softness"
        value={node.softness}
        initial={usualSoftness[node.source]}
        min={0}
        max={1}
        step={0.01}
        disabled={disabled}
        onChange={(softness, transient) => set({ softness }, transient)}
        onCommit={commit}
      />
      {node.source === 'gradient' && (
        <>
          <SelectSetting
            label="Shape"
            value={node.shape ?? 'linear'}
            options={[
              { value: 'linear', label: 'Linear' },
              { value: 'radial', label: 'Radial' },
            ]}
            disabled={disabled}
            onChange={(shape) => set({ shape: shape as 'linear' | 'radial' })}
          />
          {node.shape !== 'radial' && (
            <NumberSetting label="Angle" id="angle" value={node.angle ?? 90} initial={90} min={0} max={360} step={1} disabled={disabled} onChange={(angle, transient) => set({ angle }, transient)} onCommit={commit} />
          )}
        </>
      )}
      {node.source === 'shape' && (
        <MaskPainter picture={picture} size={exportSize('original', photo)} strokes={node.strokes ?? []} name={names.get(id)!} disabled={disabled} onChange={(strokes) => set({ strokes })} />
      )}
    </Group>
  )
}

function EndSettings({ node, id, disabled, latest, change, commit, onExport }: Of<'preview' | 'export'>) {
  return (
    <Group>
      <Field label="Name" disabled={disabled}>
        {(ids) => (
          <Input
            aria-labelledby={ids.label}
            maxLength={40}
            disabled={disabled}
            value={node.name ?? ''}
            onChange={(event) => {
              const { name: _, ...rest } = nodeIn<'preview' | 'export'>(latest(), id)!
              const named = event.target.value ? { ...rest, name: event.target.value } : rest
              change({ ...latest(), nodes: latest().nodes.map((each) => (each.id === id ? (named as GraphNode) : each)) }, true)
            }}
            onBlur={commit}
          />
        )}
      </Field>
      {node.type === 'export' && (
        <Button variant="outline" disabled={disabled || node.input === undefined} onClick={onExport}>
          <DownloadIcon />
          Export
        </Button>
      )}
    </Group>
  )
}

function Own(props: SettingsProps & { node: GraphNode }): ReactNode {
  const { node, disabled, latest, change, commit, id } = props
  switch (node.type) {
    case 'photo':
      return (
        <Group>
          <p className="text-xs text-muted-foreground">The photo you opened. Its cutout and crop are set in Studio.</p>
        </Group>
      )
    case 'style':
      return <StyleSettings key={id} {...props} node={node} />
    case 'effect':
      return <EffectNodeSettings {...props} node={node} />
    case 'adjust':
      return <AdjustSettings {...props} node={node} />
    case 'text':
      return <TextNodeSettings key={id} {...props} node={node} />
    case 'image':
      return <ImageSettings {...props} node={node} />
    case 'merge':
      return <MergeSettings {...props} node={node} />
    case 'mask':
      return <MaskSettings {...props} node={node} />
    case 'switch':
      return (
        <Group>
          <SelectSetting
            label="Passes on"
            value={String(node.on)}
            options={[
              { value: '0', label: 'First' },
              { value: '1', label: 'Second' },
            ]}
            disabled={disabled}
            onChange={(on) => change(update<'switch'>(latest(), id, { on: on === '1' ? 1 : 0 }))}
          />
        </Group>
      )
    case 'compare':
      return (
        <Group>
          <NumberSetting
            label="Divider"
            unit={percent}
            value={Math.round(node.at * 100)}
            initial={50}
            min={0}
            max={100}
            step={1}
            integer
            disabled={disabled}
            onChange={(at, transient) => change(update<'compare'>(latest(), id, { at: at / 100 }), transient)}
            onCommit={commit}
          />
        </Group>
      )
    default:
      return <EndSettings {...props} node={node} />
  }
}

export function NodeSettings(props: SettingsProps) {
  const { graph, id, names, photo, disabled, onDuplicate, onDelete, onClose } = props
  const cards = useContext(CardContext)!
  const node = graph.nodes.find((each) => each.id === id)!
  const ports = node.type === 'merge' ? [] : portsOf(node)
  return (
    <GroupHeading value="h3">
    <PadPhoto value={photo}>
      <div className="flex shrink-0 items-center gap-1 border-b py-2 pr-3 pl-4">
        <h2 className="truncate text-[0.9375rem] font-semibold">{names.get(id)}</h2>
        <Button variant="ghost" size="icon-xs" className="ml-auto pointer-coarse:size-11" aria-label={`Duplicate ${names.get(id)}`} disabled={disabled || cards.disabled} onClick={onDuplicate}>
          <CopyPlusIcon />
        </Button>
        <Button variant="ghost" size="icon-xs" className="pointer-coarse:size-11" aria-label={`Delete ${names.get(id)}`} disabled={disabled} onClick={onDelete}>
          <Trash2Icon />
        </Button>
        {onClose && (
          <Button variant="ghost" size="icon-xs" className="pointer-coarse:size-11" aria-label="Close settings" onClick={onClose}>
            <XIcon />
          </Button>
        )}
      </div>
      <div key={id} className="min-h-0 flex-1 overflow-y-auto">
        {ports.length > 0 && (
          <Group>
            {ports.map((port) => (
              <From key={port.id} {...props} port={port} label={`${portName(node, port.id)} from`} />
            ))}
          </Group>
        )}
        <Own {...props} node={node} />
      </div>
    </PadPhoto>
    </GroupHeading>
  )
}
