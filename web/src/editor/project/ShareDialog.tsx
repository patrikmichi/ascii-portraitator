import { stylesIn } from '../../effects'
import { ClipboardCopyIcon } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import type { Picturable } from '../../engine'
import { holdsPictures, painted, readLook, shareLink } from './share'

/** Where the editor is public, for links made where the editor runs on the user's own computer. */
const publicAddress = import.meta.env.VITE_PUBLIC_URL as string | undefined

interface Props {
  onImport(recipe: Picturable): void
  onClose(): void
  announce(message: string): void
}

/** Where a copied look is pasted to be used. */
function ImportForm({ onImport, onClose }: Pick<Props, 'onImport' | 'onClose'>) {
  const [pasted, setPasted] = useState('')
  const [refused, setRefused] = useState(false)
  return (
    <>
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          const read = readLook(pasted)
          if (read === 'malformed') return setRefused(true)
          onImport(read)
          onClose()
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
      {refused && (
        <p role="alert" className="text-xs text-destructive">
          This is not a look that can be read. Copy it again, whole.
        </p>
      )}
    </>
  )
}

export function ImportDialog({ open, onImport, onClose }: Pick<Props, 'onImport' | 'onClose'> & { open: boolean }) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Import a look</DialogTitle>
          <DialogDescription>Paste a look or a link that was copied from this editor. Your photo stays.</DialogDescription>
        </DialogHeader>
        <ImportForm onImport={onImport} onClose={onClose} />
      </DialogContent>
    </Dialog>
  )
}

/** Selects the whole text and keeps its start in sight, after the browser has scrolled to its end. */
function showFromStart(input: HTMLInputElement) {
  input.select()
  requestAnimationFrame(() => (input.scrollLeft = 0))
}

function Form({ recipe, onImport, onClose, announce }: Props & { recipe: Picturable }) {
  const link = shareLink(recipe, location, publicAddress)
  const text = link ?? JSON.stringify(recipe)
  const [state, setState] = useState<'copied' | 'failed'>()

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

  return (
    <>
      <DialogHeader>
        <DialogTitle>Share this look</DialogTitle>
        <DialogDescription>
          {link ? 'The link' : 'The copied look'} carries the style and its settings, never your photo or its name.
          {stylesIn(recipe).some((look) => look.texts) && ' The words of your texts are in it too.'}
          {stylesIn(recipe).some((look) => look.backdrop === 'picture') && ' Your background picture is not in it: whoever opens it is asked for one.'}
          {link && painted(recipe) && ' A painted mask is not in it: what it held back then shows everywhere.'}
          {holdsPictures(recipe) && ' Your pictures on the canvas are not in it.'}
          {!link && ' This editor runs on your computer, so a link to it would open nowhere else.'}
        </DialogDescription>
      </DialogHeader>
      <div className="flex gap-2">
        <Input readOnly aria-label={link ? 'Link' : 'Look'} value={text} onFocus={(event) => showFromStart(event.target)} />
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
      {!link && <ImportForm onImport={onImport} onClose={onClose} />}
    </>
  )
}

export function ShareDialog({ recipe, ...props }: Props & { recipe: Picturable | undefined }) {
  return (
    <Dialog open={recipe !== undefined} onOpenChange={(next) => !next && props.onClose()}>
      <DialogContent>{recipe && <Form recipe={recipe} {...props} />}</DialogContent>
    </Dialog>
  )
}
