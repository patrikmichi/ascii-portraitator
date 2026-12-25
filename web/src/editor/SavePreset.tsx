import { useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

interface Props {
  open: boolean
  title: string
  suggestion: string
  onClose(): void
  /** False when the browser kept nothing. */
  onSave(name: string): boolean
}

function Form({ title, suggestion, onClose, onSave }: Omit<Props, 'open'>) {
  const [name, setName] = useState(suggestion)
  const [failed, setFailed] = useState(false)
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (name.trim()) setFailed(!onSave(name.trim()))
  }
  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
      </DialogHeader>
      <div className="flex flex-col gap-2">
        <Label htmlFor="preset-name">Name</Label>
        <Input
          id="preset-name"
          value={name}
          maxLength={60}
          autoComplete="off"
          onFocus={(event) => event.target.select()}
          onChange={(event) => setName(event.target.value)}
        />
        {failed && (
          <p role="alert" className="text-xs text-destructive">
            This browser could not keep the look. Free some storage and try again.
          </p>
        )}
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" disabled={!name.trim()}>
          Save
        </Button>
      </DialogFooter>
    </form>
  )
}

export function SavePreset({ open, ...form }: Props) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && form.onClose()}>
      <DialogContent>
        <Form {...form} />
      </DialogContent>
    </Dialog>
  )
}
