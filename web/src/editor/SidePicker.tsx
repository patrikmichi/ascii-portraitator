/** Which style of a picture made of several the settings belong to. */
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import type { Graph } from '../engine'
import { namesOf } from './canvas/describe'

interface Props {
  graph: Graph
  sides: readonly string[]
  selected: string | undefined
  onSelect(style: string): void
}

export function SidePicker({ graph, sides, selected, onSelect }: Props) {
  const names = namesOf(graph)
  return (
    <div className="flex flex-col gap-1 border-b px-4 py-2">
      <p id="side-picker" className="text-xs text-muted-foreground">
        Several styles. Settings of
      </p>
      <ToggleGroup
        aria-labelledby="side-picker"
        spacing={0}
        className="w-full flex-wrap rounded-lg bg-muted p-0.5"
        value={selected ? [selected] : []}
        onValueChange={(next) => next[0] && onSelect(next[0])}
      >
        {sides.map((id) => (
          <ToggleGroupItem
            key={id}
            value={id}
            className="h-7 flex-1 rounded-md! text-xs text-muted-foreground aria-pressed:bg-background aria-pressed:text-foreground pointer-coarse:h-10"
          >
            {names.get(id)!.replace(/^Style /, '')}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </div>
  )
}
