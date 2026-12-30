import { toast } from 'sonner'
import { AlertDialog, AlertDialogClose, AlertDialogContent, AlertDialogDescription, AlertDialogTitle } from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'

export function ClearDialog({
  open,
  elsewhere,
  onClose,
  onClear,
}: {
  open: boolean
  /** Another tab is the one keeping its work, which is then what gets removed. */
  elsewhere: boolean
  onClose(): void
  onClear(): Promise<void>
}) {
  return (
    <AlertDialog open={open} onOpenChange={(next) => !next && onClose()}>
      <AlertDialogContent>
        <AlertDialogTitle className="text-base font-semibold">Remove the kept work?</AlertDialogTitle>
        <AlertDialogDescription>
          {elsewhere && 'Another tab is keeping its work on this device, and that is what gets removed. '}
          The photo, cutout, settings and Flow branches kept on this device are deleted for good, and the editor starts again with the sample. Saved looks, favorites and models stay.
        </AlertDialogDescription>
        <div className="flex justify-end gap-2">
          <AlertDialogClose render={<Button variant="outline" />}>Cancel</AlertDialogClose>
          <Button onClick={() => void onClear().catch(() => toast.error('The kept work could not be removed.'))}>
            Remove
          </Button>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  )
}
