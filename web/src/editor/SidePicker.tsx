/** Which side of a merged picture the settings belong to. */
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { branchName, type Branches } from './flow/branches'
import { leavesOf, shownOutput } from './flow/merges'

export function SidePicker({ branches, onSelect }: { branches: Branches; onSelect(branch: number): void }) {
  const sides = leavesOf(branches, shownOutput(branches))
  return (
    <div className="flex flex-col gap-1 border-b px-4 py-2">
      <p id="side-picker" className="text-xs text-muted-foreground">
        Merged picture. Settings of
      </p>
      <ToggleGroup
        aria-labelledby="side-picker"
        spacing={0}
        className="w-full rounded-lg bg-muted p-0.5"
        value={[String(branches.selected)]}
        onValueChange={(next) => next[0] && onSelect(Number(next[0]))}
      >
        {sides.map((id) => (
          <ToggleGroupItem
            key={id}
            value={String(id)}
            className="h-7 flex-1 rounded-md! text-xs text-muted-foreground aria-pressed:bg-background aria-pressed:text-foreground pointer-coarse:h-10"
          >
            {branchName(branches.list.findIndex((branch) => branch.id === id))}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </div>
  )
}
