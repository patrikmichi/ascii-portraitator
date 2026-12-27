import { Button } from '@/components/ui/button'
import { ActionBar } from '../ActionBar'

export function CropBar({ onDone, onCancel }: { onDone(): void; onCancel(): void }) {
  return (
    <ActionBar role="group" aria-label="Crop">
      <Button variant="ghost" onClick={onCancel}>
        Cancel
      </Button>
      <Button onClick={onDone}>Done</Button>
    </ActionBar>
  )
}
