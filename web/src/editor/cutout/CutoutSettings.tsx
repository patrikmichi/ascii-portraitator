import { useRef, useState } from 'react'
import { toast } from 'sonner'
import { AlertDialog, AlertDialogClose, AlertDialogContent, AlertDialogDescription, AlertDialogTitle } from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { importedProvider, type LocalApi, type MaskProvider } from '../../masking'
import { Field } from '../inspector/Field'
import { SwitchSetting } from '../inspector/SwitchSetting'
import { acceptedTypes } from '../photo'
import { AddModel } from './AddModel'
import { customModel } from './custom'
import { forPhoto } from './stale'
import { builtIn, type Cutout } from './useCutout'

const addNew = 'add'
const custom = 'custom'

/** fal.ai is asked about once, until the page is loaded again. */
let agreed = false

interface Props {
  cutout: Cutout
  added: readonly MaskProvider[]
  /** What the local app offers. Absent on a static site. */
  local: LocalApi | undefined
  /** The open photo. */
  image: ImageData | undefined
  refining: boolean
  /** The user changed how the photo is cut out. */
  onAct(): void
  onRefine(): void
  /** A mask replaced the one that was brushed on. */
  onReplaced(): void
  onModelAdded(): Promise<void>
}

export function CutoutSettings({ cutout, added, local, image, refining, onAct, onRefine, onReplaced, onModelAdded }: Props) {
  const [adding, setAdding] = useState(false)
  /** The fal.ai model waiting for the user's word, and the photo the word is about. */
  const [asked, setAsking] = useState<{ provider: MaskProvider; image: ImageData }>()
  const asking = forPhoto(asked, image)
  // Forgotten for good, so that returning to the photo does not ask out of nowhere.
  if (asked && !asking) setAsking(undefined)
  const [endpoint, setEndpoint] = useState<string>()
  const [returns, setReturns] = useState<'cutout' | 'mask'>('cutout')
  const file = useRef<HTMLInputElement>(null)
  const { on, transparent } = cutout
  const off = !image || !on || transparent

  const folder = local?.providers.filter(({ id }) => id.startsWith('folder:')) ?? []
  const fal = local?.providers.filter(({ id }) => id.startsWith('fal:')) ?? []
  const models = [{ id: builtIn, label: 'Portrait' }, ...added, ...folder]
  const chosen =
    cutout.model === 'imported' ? 'Imported mask' : (cutout.remote?.label ?? models.find(({ id }) => id === cutout.model)?.label)

  const send = (provider: MaskProvider) => {
    if (!agreed) return setAsking({ provider, image: image! })
    cutout.send(provider)
  }

  const pick = (value: string) => {
    onAct()
    if (value === addNew) return setAdding(true)
    if (value === custom) return setEndpoint('')
    setEndpoint(undefined)
    const remote = fal.find(({ id }) => id === value)
    if (remote) return send(remote)
    cutout.choose(value)
  }

  const importMask = async (chosenFile: File) => {
    try {
      if (await cutout.supply((image) => importedProvider(chosenFile).mask(image, new AbortController().signal))) onReplaced()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'The mask could not be read.')
    }
  }

  return (
    <>
      <SwitchSetting
        label="Cut out person"
        checked={on || transparent}
        disabled={!image || transparent}
        onChange={(next) => {
          onAct()
          cutout.setOn(next)
        }}
      />
      {transparent && <p className="text-xs text-muted-foreground">This photo is already cut out.</p>}
      <Field
        label="Cutout model"
        disabled={off}
        value={
          <Select value={cutout.model} disabled={off} onValueChange={(next) => next !== null && pick(next)}>
            <SelectTrigger aria-label="Cutout model" size="sm" className="max-w-40 text-xs">
              <SelectValue>{() => chosen ?? 'Portrait'}</SelectValue>
            </SelectTrigger>
            <SelectContent alignItemWithTrigger={false} align="end" className="w-auto">
              {models.map(({ id, label }) => (
                <SelectItem key={id} value={id}>
                  {label}
                </SelectItem>
              ))}
              {local?.fal && (
                <SelectGroup>
                  <SelectLabel>fal.ai</SelectLabel>
                  {fal.map(({ id, label }) => (
                    <SelectItem key={id} value={id}>
                      {label}
                    </SelectItem>
                  ))}
                  <SelectItem value={custom}>Custom model…</SelectItem>
                </SelectGroup>
              )}
              <SelectItem value={addNew}>Add a model…</SelectItem>
            </SelectContent>
          </Select>
        }
      >
        {local && !local.fal && (
          <p className="text-xs text-muted-foreground">
            Add a fal.ai key with <code>portraitator fal login</code>.
          </p>
        )}
        {local?.folderError && (
          <p role="alert" className="text-xs break-words text-destructive">
            {local.folderError}
          </p>
        )}
      </Field>
      {endpoint !== undefined && !off && (
        <form
          className="flex flex-col gap-1.5"
          onSubmit={(event) => {
            event.preventDefault()
            if (endpoint.trim()) send(customModel(endpoint.trim(), returns))
          }}
        >
          <Input
            aria-label="fal.ai endpoint ID"
            placeholder="fal-ai/…"
            autoComplete="off"
            value={endpoint}
            onChange={(event) => setEndpoint(event.target.value)}
          />
          <ToggleGroup
            aria-label="The endpoint returns"
            spacing={0}
            className="w-full rounded-lg border border-input p-px"
            value={[returns]}
            onValueChange={(next) => next[0] && setReturns(next[0] as typeof returns)}
          >
            <ToggleGroupItem value="cutout" className="flex-1 rounded-md! text-muted-foreground">
              Cutout
            </ToggleGroupItem>
            <ToggleGroupItem value="mask" className="flex-1 rounded-md! text-muted-foreground">
              Black and white mask
            </ToggleGroupItem>
          </ToggleGroup>
          <Button type="submit" variant="outline" disabled={!endpoint.trim()}>
            Use this model
          </Button>
        </form>
      )}
      <div className="flex flex-col gap-2">
        <Button variant="outline" disabled={off || !cutout.result} aria-pressed={refining} onClick={onRefine}>
          Refine edges
        </Button>
        <Button variant="outline" disabled={off} onClick={() => file.current?.click()}>
          Import mask
        </Button>
        <input
          ref={file}
          type="file"
          accept={acceptedTypes.join(',')}
          aria-label="Mask file"
          hidden
          onChange={(event) => {
            const chosenFile = event.target.files?.[0]
            if (chosenFile) void importMask(chosenFile)
            event.target.value = ''
          }}
        />
      </div>
      {image && (
        <AddModel
          open={adding}
          image={image}
          onClose={() => setAdding(false)}
          onAdded={(id) => {
            setAdding(false)
            void onModelAdded().then(() => cutout.choose(id))
          }}
        />
      )}
      <AlertDialog open={asking !== undefined} onOpenChange={(open) => !open && setAsking(undefined)}>
        <AlertDialogContent>
          <AlertDialogTitle className="text-base font-semibold">Send this photo to fal.ai?</AlertDialogTitle>
          <AlertDialogDescription>It leaves this device, and fal.ai may charge your account.</AlertDialogDescription>
          <div className="flex justify-end gap-2">
            <AlertDialogClose render={<Button variant="outline" />}>Cancel</AlertDialogClose>
            <Button
              onClick={() => {
                agreed = true
                cutout.send(asking!.provider)
                setAsking(undefined)
              }}
            >
              Send photo
            </Button>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
