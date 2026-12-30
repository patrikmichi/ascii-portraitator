import { useState } from 'react'
import { toast } from 'sonner'
import { AlertDialog, AlertDialogClose, AlertDialogContent, AlertDialogDescription, AlertDialogTitle } from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { saveKept } from './asFile'
import type { Trouble } from './useKeeping'

const words: Record<Trouble, string> = {
  newer: 'The work kept on this device was made by a newer version of the editor. It is left as it is, and changes here are not kept.',
  damaged: 'The work kept on this device could not be read. It is left as it is, and changes here are not kept.',
  elsewhere: 'Another tab is keeping its work on this device. Changes in this one are not kept.',
  refused: 'This browser does not let the editor keep your work. Save the project to keep it.',
  unwritten: 'Your latest changes could not be kept; storage may be full. Save the project to keep them.',
}

export async function saveKeptAsFile() {
  try {
    const saved = await saveKept()
    if (saved === 'photo') toast.info('Only the photo could be saved.')
    if (saved === 'nothing') toast.error('There is nothing that could be saved.')
  } catch (error) {
    console.warn('The kept work could not be saved', error)
    toast.error('The kept work could not be saved.')
  }
}

/** What stands above the editor while its work is not being kept. */
export function KeptNotice({
  trouble,
  readable,
  onTakeOver,
  onRemove,
  onSaveProject,
}: {
  /** Absent while the work is kept. */
  trouble: Trouble | undefined
  /** Whether the store can be read at all, which one changed by a newer version cannot. */
  readable: boolean
  onTakeOver(): void
  /** Resolves to false where the store has come to hold something else, which was left alone. */
  onRemove(): Promise<boolean>
  /** Absent while there is no picture. */
  onSaveProject: (() => void) | undefined
}) {
  const [asking, setAsking] = useState(false)
  const unread = readable && (trouble === 'newer' || trouble === 'damaged')
  return (
    // There from the start, since what arrives together with its words is often not read out.
    <div
      role="status"
      data-testid="kept-notice"
      className={cn(trouble && 'flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b bg-muted px-3 py-1.5 text-xs')}
    >
      {trouble && <p className="min-w-0 flex-1">{words[trouble]}</p>}
      {trouble === 'elsewhere' && (
        <Button variant="outline" className="h-7 text-xs" onClick={onTakeOver}>
          Keep this tab's work
        </Button>
      )}
      {(trouble === 'refused' || trouble === 'unwritten') && (
        <Button variant="outline" className="h-7 text-xs" disabled={!onSaveProject} onClick={onSaveProject}>
          Save project
        </Button>
      )}
      {unread && (
        <>
          <Button variant="outline" className="h-7 text-xs" onClick={() => void saveKeptAsFile()}>
            Save it as a file
          </Button>
          <Button variant="outline" className="h-7 text-xs" onClick={() => setAsking(true)}>
            Remove it
          </Button>
          <AlertDialog open={asking} onOpenChange={setAsking}>
            <AlertDialogContent>
              <AlertDialogTitle className="text-base font-semibold">Remove the kept work?</AlertDialogTitle>
              <AlertDialogDescription>It is deleted from this device for good, and the work on screen is kept from then on.</AlertDialogDescription>
              <div className="flex justify-end gap-2">
                <AlertDialogClose render={<Button variant="outline" />}>Cancel</AlertDialogClose>
                <Button
                  onClick={() => {
                    setAsking(false)
                    onRemove().then(
                      (removed) => removed || toast.error('The kept work has changed since this tab read it, so it was left alone. Reload to see it.'),
                      () => toast.error('The kept work could not be removed.'),
                    )
                  }}
                >
                  Remove
                </Button>
              </div>
            </AlertDialogContent>
          </AlertDialog>
        </>
      )}
    </div>
  )
}
