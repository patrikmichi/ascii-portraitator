import { ClipboardCopyIcon } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import type { Recipe } from '../../engine'
import { readLook, shareLink } from './share'

/** Where the editor is public, for links made where the editor runs on the user's own computer. */
const publicAddress = import.meta.env.VITE_PUBLIC_URL as string | undefined

interface Props {
  onImport(recipe: Recipe): void
  onClose(): void
  announce(message: string): void
}

function Form({ recipe, onImport, onClose, announce }: Props & { recipe: Recipe }) {
  const link = shareLink(recipe, location, publicAddress)
  const text = link ?? JSON.stringify(recipe)
  const [state, setState] = useState<'copied' | 'failed'>()
  const [pasted, setPasted] = useState('')
  const [refused, setRefused] = useState(false)

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setState('copied')
      announce(link ? 'Link copied' : 'Look copied')
    } catch (error) {
      console.warn('The look could not be copied', error)
      setState('failed')
    }
  }

  const add = () => {
    const read = readLook(pasted)
    if (read === 'malformed') return setRefused(true)
    onImport(read)
    onClose()
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Share this look</DialogTitle>
        <DialogDescription>
          {link ? 'The link' : 'The copied look'} carries the style and its settings, never your photo or its name.
          {!link && ' This editor runs on your computer, so a link to it would open nowhere else.'}
        </DialogDescription>
      </DialogHeader>
      <div className="flex gap-2">
        <Input readOnly aria-label={link ? 'Link' : 'Look'} value={text} onFocus={(event) => event.target.select()} />
        <Button onClick={() => void copy()}>
          <ClipboardCopyIcon />
          {state === 'copied' ? 'Copied' : link ? 'Copy link' : 'Copy look'}
        </Button>
      </div>
      {state === 'failed' && (
        <p role="alert" className="text-xs text-destructive">
          It could not be copied. Select it and copy it by hand.
        </p>
      )}
      {!link && (
        <form
          className="flex gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            add()
          }}
        >
          <Input
            aria-label="Look to import"
            placeholder="Paste a copied look"
            value={pasted}
            onChange={(event) => {
              setPasted(event.target.value)
              setRefused(false)
            }}
          />
          <Button type="submit" variant="outline" disabled={!pasted.trim()}>
            Import look
          </Button>
        </form>
      )}
      {refused && (
        <p role="alert" className="text-xs text-destructive">
          This is not a look that can be read. Copy it again, whole.
        </p>
      )}
    </>
  )
}

export function ShareDialog({ recipe, ...props }: Props & { recipe: Recipe | undefined }) {
  return (
    <Dialog open={recipe !== undefined} onOpenChange={(next) => !next && props.onClose()}>
      <DialogContent>{recipe && <Form recipe={recipe} {...props} />}</DialogContent>
    </Dialog>
  )
}
