import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { addUserModel } from '../../masking'
import { anyBackend, modelProvider } from '../../masking/models'
import type { Opening } from './stale'

const normalizations = {
  unit: { label: '0 to 1', mean: [0, 0, 0], std: [1, 1, 1] },
  imagenet: { label: 'ImageNet', mean: [0.485, 0.456, 0.406], std: [0.229, 0.224, 0.225] },
  signed: { label: '−1 to 1', mean: [0.5, 0.5, 0.5], std: [0.5, 0.5, 0.5] },
} as const

type Normalization = keyof typeof normalizations

interface Props {
  image: ImageData
  opening: Opening
  onClose(): void
  onAdded(id: string): void
}

function Form({ image, opening, onClose, onAdded }: Props) {
  const [file, setFile] = useState<File>()
  const [size, setSize] = useState('512')
  const [normalization, setNormalization] = useState<Normalization>('signed')
  const [state, setState] = useState<'new' | 'testing' | 'tested' | 'adding'>('new')
  const [error, setError] = useState<string>()
  const running = useRef<AbortController>(undefined)
  // A test says something about the photo it ran on, and about no other. Also aborts on closing.
  useEffect(
    () => () => {
      running.current?.abort()
      setState('new')
      setError(undefined)
    },
    [opening],
  )

  const inputSize = Number(size)
  const valid = file && Number.isInteger(inputSize) && inputSize >= 32 && inputSize <= 2048
  // The file is a parameter: React's compiler reads what a function reads of a value during rendering.
  const settings = (chosen: File) => {
    const { mean, std } = normalizations[normalization]
    return { label: chosen.name.replace(/\.onnx$/i, ''), inputSize, mean, std }
  }

  /** Forgets a test once what it tested has changed. */
  const changed = () => {
    running.current?.abort()
    setState('new')
    setError(undefined)
  }

  const attempt = async (next: 'testing' | 'adding', work: (signal: AbortSignal) => Promise<void>) => {
    changed()
    const { signal } = (running.current = new AbortController())
    setState(next)
    try {
      await work(signal)
    } catch (failure) {
      if (signal.aborted) return
      setState('new')
      setError(failure instanceof Error ? failure.message : String(failure))
    }
  }

  const test = (chosen: File) =>
    attempt('testing', async (signal) => {
      const trial = modelProvider(
        'trial',
        'Trial',
        async () => true,
        async () => ({
          ...settings(chosen),
          key: `trial:${crypto.randomUUID()}`,
          backends: await anyBackend(),
          bytes: () => chosen.arrayBuffer(),
        }),
      )
      await trial.mask(image, signal)
      signal.throwIfAborted()
      setState('tested')
    })

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (state !== 'tested' || !file) return
    void attempt('adding', async (signal) => {
      const { id } = await addUserModel(file, settings(file), signal)
      onAdded(`user:${id}`)
    })
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <DialogHeader>
        <DialogTitle>Add a model</DialogTitle>
        <DialogDescription>An ONNX cutout model. It stays in this browser.</DialogDescription>
      </DialogHeader>
      <div className="flex flex-col gap-2">
        <Label htmlFor="model-file">File</Label>
        <Input
          id="model-file"
          type="file"
          accept=".onnx"
          onChange={(event) => {
            changed()
            setFile(event.target.files?.[0])
          }}
        />
        <Label htmlFor="model-size">Input size</Label>
        <Input
          id="model-size"
          type="number"
          min={32}
          max={2048}
          value={size}
          onChange={(event) => {
            changed()
            setSize(event.target.value)
          }}
        />
        <Label id="model-normalization">Normalization</Label>
        <Select
          value={normalization}
          onValueChange={(next) => {
            changed()
            setNormalization(next as Normalization)
          }}
        >
          <SelectTrigger aria-labelledby="model-normalization" className="w-full">
            <SelectValue>{() => normalizations[normalization].label}</SelectValue>
          </SelectTrigger>
          <SelectContent alignItemWithTrigger={false}>
            {Object.entries(normalizations).map(([value, { label }]) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {state === 'tested' && (
          <p role="status" className="text-xs">
            The model works on this photo.
          </p>
        )}
        {error && (
          <p role="alert" className="text-xs break-words text-destructive">
            {error}
          </p>
        )}
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button variant="outline" disabled={!valid || state === 'testing' || state === 'adding'} onClick={() => file && test(file)}>
          {state === 'testing' ? 'Testing…' : 'Test on this photo'}
        </Button>
        <Button type="submit" disabled={state !== 'tested'}>
          Add model
        </Button>
      </DialogFooter>
    </form>
  )
}

export function AddModel({ open, ...form }: Props & { open: boolean }) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && form.onClose()}>
      <DialogContent>
        <Form {...form} />
      </DialogContent>
    </Dialog>
  )
}
