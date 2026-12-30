import { ArrowDownIcon, ArrowUpIcon } from 'lucide-react'
import { blends, scopes, type Blend, type Scope } from '../../engine'
import { BackgroundSettings } from '../background/BackgroundSettings'
import { LookColors } from '../inspector/ColorSetting'
import { Group } from '../inspector/Group'
import { NumberSetting } from '../inspector/NumberSetting'
import { SelectSetting } from '../inspector/SelectSetting'
import { SwitchSetting } from '../inspector/SwitchSetting'
import { IconButton } from '../IconButton'
import { blendOptions } from '../layers/blends'
import { drawnProblem, moved, setLayer, stackOf, titles, viewOf, within } from '../layers/stack'
import { textLabel, textsOf } from '../text/texts'
import { sectionProps, useBranch } from './context'
import type { FlowNode } from './graph'
import { NodeCard } from './NodeCard'
import { NodeItems } from './NodeItems'

const areas = scopes.map((value) => ({ value, label: { all: 'Everything', subject: 'Subject', background: 'Background' }[value] }))

/** The layers of a branch in their order, and what lies behind them all. */
export function CombineNode({ node }: { node: FlowNode & { type: 'combine' } }) {
  const { flow, recipe, name } = useBranch(node.branch)
  const stack = stackOf(recipe)
  const names = titles(stack)
  const whole = sectionProps(flow, recipe, node.branch)
  const { change, commit, disabled } = whole
  const several = stack.length > 1
  const { background, ink, accent } = recipe.color
  return (
    <NodeCard title="Combine" branch={{ id: node.branch, name }} input output menu={<NodeItems node={node} />}>
      <LookColors value={accent ? [background, ink, accent] : [background, ink]}>
        {/* From the top of the picture down, as the layers are listed in Studio. */}
        {stack.map((_, at) => {
          const index = stack.length - 1 - at
          const layer = stack[index]!
          const title = names[index]!
          const view = viewOf(recipe, index)
          return (
            <Group key={index}>
              <div className="flex items-center gap-1">
                <h4 className="mr-auto truncate text-xs font-medium">
                  {index + 1}. {title}
                </h4>
                {several && (
                  <>
                    <IconButton label={`Move ${title} up`} size="icon-xs" disabled={disabled || index === stack.length - 1} onClick={() => change((now) => moved(now, index, index + 1))}>
                      <ArrowUpIcon />
                    </IconButton>
                    <IconButton label={`Move ${title} down`} size="icon-xs" disabled={disabled || index === 0} onClick={() => change((now) => moved(now, index, index - 1))}>
                      <ArrowDownIcon />
                    </IconButton>
                  </>
                )}
              </div>
              <SwitchSetting label={`Show ${title}`} checked={!layer.hidden} disabled={disabled} onChange={(shown) => change((now) => setLayer(now, index, { hidden: !shown }))} />
              <SelectSetting
                label={`Area of ${title}`}
                value={layer.area}
                options={areas}
                disabled={disabled || !flow.cutout.masked}
                onChange={(area) => change((now) => setLayer(now, index, { area: area as Scope }))}
              />
              <SelectSetting
                label={`Blend mode of ${title}`}
                value={layer.blend}
                options={blendOptions}
                disabled={disabled}
                onChange={(blend) => blends.includes(blend as Blend) && change((now) => within(now, index, (each) => ({ ...each, blend: blend as Blend })))}
              />
              <NumberSetting
                label={`Opacity of ${title}`}
                value={view.styleOpacity}
                initial={1}
                min={0}
                max={1}
                step={0.01}
                disabled={disabled}
                onChange={(styleOpacity, transient) => change((now) => within(now, index, (each) => ({ ...each, styleOpacity })), transient)}
                onCommit={commit}
              />
            </Group>
          )
        })}
        {textsOf(recipe).length > 0 && (
          <Group title="Texts">
            {textsOf(recipe).map((text, index) => (
              <p key={index} className="truncate text-xs text-muted-foreground">
                {textLabel(text)}
              </p>
            ))}
          </Group>
        )}
        <Group title="Background">
          <BackgroundSettings {...whole} own={flow.ownOf(node.branch)} picture={flow.picture} problem={drawnProblem(recipe, flow.tones, flow.cutout.masked)} />
        </Group>
      </LookColors>
    </NodeCard>
  )
}
