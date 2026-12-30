/** What takes the editor's place when its interface has failed. It reads the store, and writes nothing to it. */
import { Component, useEffect, useState, type ErrorInfo, type ReactNode } from 'react'
import { toast } from 'sonner'
import { AlertDialog, AlertDialogClose, AlertDialogContent, AlertDialogDescription, AlertDialogTitle } from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Toaster } from '@/components/ui/sonner'
import { forgetAttempts } from './attempts'
import { clearEntries, openStore, readEntries } from './db'
import { saveKeptAsFile } from './KeptNotice'
import { takeOver, type Session } from './session'

async function withStore<T>(use: (db: IDBDatabase) => Promise<T>): Promise<T> {
  const db = await openStore()
  try {
    return await use(db)
  } finally {
    db.close()
  }
}

/** `repeated` where bringing the work back has failed twice, so that it is not tried by itself again. */
export function Recovery({ session, repeated = false }: { session: Session; repeated?: boolean }) {
  /** What is kept is then not what was on this screen. */
  const elsewhere = !session.owner
  /** Whether there is work on the device; unknown until the store has answered. */
  const [kept, setKept] = useState<boolean>()
  const [asking, setAsking] = useState(false)
  useEffect(() => {
    withStore(readEntries).then(
      (entries) => setKept(entries.settings !== undefined),
      () => setKept(false),
    )
  }, [])

  const bringBack = () => {
    if (repeated) forgetAttempts()
    location.reload()
  }
  const startAgain = async () => {
    try {
      if (kept) {
        // Another tab would go on writing beside a photo that is gone.
        await takeOver(session)
        await withStore(clearEntries)
      }
      forgetAttempts()
      location.reload()
    } catch (error) {
      console.warn('The kept work could not be removed', error)
      toast.error('The kept work could not be removed.')
    }
  }

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-3 p-6 text-center">
      <div role="alert" className="flex flex-col items-center gap-3">
        <h1 className="text-base font-semibold">{repeated ? 'The editor failed twice with your work' : 'Something went wrong'}</h1>
        {kept !== undefined && (
          <p className="max-w-md text-sm text-muted-foreground">
            {!kept
              ? 'No work is kept on this device.'
              : elsewhere
                ? 'The work kept on this device is that of another tab.'
                : repeated
                  ? 'Your work is still kept on this device. Save it as a file before you start again.'
                  : 'Your work is kept on this device.'}
          </p>
        )}
      </div>
      <div className="flex flex-wrap justify-center gap-2">
        {kept && (
          <>
            <Button variant={repeated ? 'outline' : 'default'} onClick={bringBack}>
              {repeated ? 'Try once more' : 'Bring my work back'}
            </Button>
            <Button variant={repeated ? 'default' : 'outline'} onClick={() => void saveKeptAsFile()}>
              Save it as a file
            </Button>
          </>
        )}
        <Button variant={kept === false ? 'default' : 'outline'} disabled={kept === undefined} onClick={() => (kept ? setAsking(true) : void startAgain())}>
          Start again
        </Button>
      </div>
      <AlertDialog open={asking} onOpenChange={setAsking}>
        <AlertDialogContent>
          <AlertDialogTitle className="text-base font-semibold">Start again without your work?</AlertDialogTitle>
          <AlertDialogDescription>
            {elsewhere && 'Another tab is keeping its work on this device, and that is what gets removed. '}
            The photo, cutout, settings and Flow branches kept on this device are deleted for good.
          </AlertDialogDescription>
          <div className="flex justify-end gap-2">
            <AlertDialogClose render={<Button variant="outline" />}>Cancel</AlertDialogClose>
            <Button onClick={() => void startAgain()}>Remove and start again</Button>
          </div>
        </AlertDialogContent>
      </AlertDialog>
      <Toaster theme={document.documentElement.classList.contains('dark') ? 'dark' : 'light'} />
    </main>
  )
}

export class Boundary extends Component<{ session: Session; children: ReactNode }, { failed: boolean }> {
  override state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  override componentDidCatch(error: unknown, { componentStack }: ErrorInfo) {
    console.warn('The editor failed', error, componentStack)
  }

  override render() {
    return this.state.failed ? <Recovery session={this.props.session} /> : this.props.children
  }
}
