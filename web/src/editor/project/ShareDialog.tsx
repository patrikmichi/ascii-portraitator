import { ClipboardCopyIcon } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'

function Form({ link, announce }: { link: string; announce(message: string): void }) {
  const [state, setState] = useState<'copied' | 'failed'>()
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link)
      setState('copied')
      announce('Link copied')
    } catch (error) {
      console.warn('The link could not be copied', error)
      setState('failed')
    }
  }
  return (
    <>
      <DialogHeader>
        <DialogTitle>Share this look</DialogTitle>
        <DialogDescription>The link carries the style and its settings, never your photo or its name.</DialogDescription>
      </DialogHeader>
      <div className="flex gap-2">
        <Input readOnly aria-label="Link" value={link} onFocus={(event) => event.target.select()} />
        <Button onClick={() => void copy()}>
          <ClipboardCopyIcon />
          {state === 'copied' ? 'Copied' : 'Copy link'}
        </Button>
      </div>
      {state === 'failed' && (
        <p role="alert" className="text-xs text-destructive">
          The link could not be copied. Select it and copy it by hand.
        </p>
      )}
    </>
  )
}

export function ShareDialog({ link, onClose, announce }: { link: string | undefined; onClose(): void; announce(message: string): void }) {
  return (
    <Dialog open={link !== undefined} onOpenChange={(next) => !next && onClose()}>
      <DialogContent>{link !== undefined && <Form link={link} announce={announce} />}</DialogContent>
    </Dialog>
  )
}
