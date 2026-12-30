import { useState } from 'react'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { parseRecipe } from '../../effects'
import { layersOf, type Recipe } from '../../engine'
import { BackgroundSettings } from '../background/BackgroundSettings'
import { withStyle } from '../catalog'
import { ColorSection } from '../inspector/ColorSection'
import { LookColors } from '../inspector/ColorSetting'
import type { SectionProps } from '../inspector/context'
import { Group } from '../inspector/Group'
import { SearchSelect } from '../inspector/SearchSelect'
import { styleChoices } from '../inspector/styleChoices'
import { StyleSection } from '../inspector/StyleSection'
import { Swatches } from '../inspector/Swatches'
import { alone, backdropName, previewSlot } from '../layers/LayersSection'
import { drawnProblem, viewOf, within } from '../layers/stack'
import { LookPicture } from '../LookPicture'
import { sectionProps, useBranch } from './context'
import type { FlowNode } from './graph'
import { NodeCard } from './NodeCard'
import { NodeItems } from './NodeItems'

/** The style and its settings of one layer of a branch. */
export function StyleNode({ node }: { node: FlowNode & { type: 'style' } }) {
  const { flow, recipe, name } = useBranch(node.branch)
  const [tab, setTab] = useState('settings')
  const { index } = node
  const view = viewOf(recipe, index)
  const own = flow.ownOf(node.branch)
  // A layer above the bottom one has its style's own settings to go back to, and the look's colors.
  const ownView: Recipe = index
    ? { ...view, style: parseRecipe({ version: 1, style: { id: view.style.id } }).style, intensity: own.intensity, color: own.color, styleOpacity: 1, blend: 'normal' }
    : own
  const whole = sectionProps(flow, recipe, node.branch)
  const change: SectionProps['change'] = (update, transient) => whole.change((now) => within(now, index, update), transient)
  const layer = { ...whole, recipe: view, change }
  const status = layersOf(recipe, { mask: flow.cutout.masked ? true : undefined })[index]!
  const background = node.background !== undefined
  const shown = tab === 'background' && !background ? 'settings' : tab
  return (
    <NodeCard title={layersOf(recipe, {}).length > 1 ? `Style ${index + 1}` : 'Style'} branch={{ id: node.branch, name, layer: index }} input output menu={<NodeItems node={node} label="Delete style" />}>
      <LookColors value={view.color.accent ? [view.color.background, view.color.ink, view.color.accent] : [view.color.background, view.color.ink]}>
        <Group>
          <SearchSelect label="Style" value={view.style.id} groups={styleChoices} disabled={flow.disabled} onChange={(id) => change((now) => withStyle(now, id))} />
          <div className="h-28 overflow-hidden rounded-md bg-muted">
            <LookPicture photo={flow.small} slot={`layer node ${previewSlot(recipe, status)}`} recipe={alone(recipe, status)} />
          </div>
        </Group>
        <Tabs value={shown} onValueChange={(next) => setTab(next as string)}>
          <TabsList variant="line" aria-label="Style settings" className="px-4">
            <TabsTrigger value="settings">Settings</TabsTrigger>
            <TabsTrigger value="colors">Colors</TabsTrigger>
            {background && <TabsTrigger value="background">Background</TabsTrigger>}
          </TabsList>
          <TabsContent value="settings">
            <StyleSection
              {...layer}
              own={ownView}
              error={flow.previews.get(node.branch)?.problem}
              bottom={index === 0}
              // Where layers are combined, the background is set in the node that combines them.
              background={{ name: backdropName(recipe), waiting: false, onOpen: () => setTab('background') }}
            />
          </TabsContent>
          <TabsContent value="colors">
            <Group>
              <Swatches recipe={view} own={own} disabled={flow.disabled} change={change} />
            </Group>
            <Group>
              <ColorSection {...layer} />
            </Group>
          </TabsContent>
          {background && (
            <TabsContent value="background">
              <Group>
                <BackgroundSettings {...whole} own={own} picture={flow.picture} problem={drawnProblem(recipe, flow.tones, flow.cutout.masked)} />
              </Group>
            </TabsContent>
          )}
        </Tabs>
      </LookColors>
    </NodeCard>
  )
}
