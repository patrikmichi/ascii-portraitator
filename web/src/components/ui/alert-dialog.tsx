import { AlertDialog as AlertDialogPrimitive } from '@base-ui/react/alert-dialog'

const AlertDialog = AlertDialogPrimitive.Root
const AlertDialogTitle = AlertDialogPrimitive.Title
const AlertDialogDescription = AlertDialogPrimitive.Description
const AlertDialogClose = AlertDialogPrimitive.Close

/** A question that has to be answered before anything else. */
function AlertDialogContent(props: AlertDialogPrimitive.Popup.Props) {
  return (
    <AlertDialogPrimitive.Portal>
      <AlertDialogPrimitive.Backdrop className="fixed inset-0 z-50 bg-black/50" />
      <AlertDialogPrimitive.Popup
        data-slot="alert-dialog-content"
        className="fixed top-1/2 left-1/2 z-50 grid w-full max-w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 gap-4 rounded-xl border bg-popover p-4 text-sm text-popover-foreground outline-none sm:max-w-sm"
        {...props}
      />
    </AlertDialogPrimitive.Portal>
  )
}

export { AlertDialog, AlertDialogClose, AlertDialogContent, AlertDialogDescription, AlertDialogTitle }
