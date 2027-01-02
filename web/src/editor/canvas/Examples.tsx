import { Button } from '@/components/ui/button'
import { examples, type Example } from './starters'

export function Examples({ disabled, onChoose }: { disabled: boolean; onChoose(example: Example): void }) {
  return (
    <div role="group" aria-label="Examples" className="flex flex-col gap-2">
      <p aria-hidden="true" className="text-xs text-muted-foreground">
        Start from an example
      </p>
      {examples.map((example) => (
        <Button key={example.name} variant="outline" className="h-auto min-h-8 whitespace-normal pointer-coarse:min-h-11" disabled={disabled} onClick={() => onChoose(example)}>
          {example.name}
        </Button>
      ))}
    </div>
  )
}
