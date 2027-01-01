import { Component, lazy, Suspense, type ComponentProps, type ErrorInfo } from 'react'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'

const load = () => lazy(() => import('./CanvasScreen').then(({ CanvasScreen }) => ({ default: CanvasScreen })))

/** React keeps a failed load for good, so a failure is followed by a fresh one. */
let View = load()

type Props = ComponentProps<typeof View> & { onLeave(): void }

/** The canvas, fetched when it is first asked for. Its failure leaves the rest of the editor be. */
export class CanvasLoader extends Component<Props, { failed: boolean }> {
  override state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  override componentDidCatch(error: unknown, { componentStack }: ErrorInfo) {
    console.warn('Flow could not be shown', error, componentStack)
    View = load()
  }

  override render() {
    const { onLeave, ...props } = this.props
    if (this.state.failed) {
      return (
        <div role="alert" className="flex size-full flex-col items-center justify-center gap-3 p-6 text-center">
          <p className="text-sm font-medium">Flow could not be shown.</p>
          <p className="max-w-sm text-xs text-muted-foreground">Your work is kept. Should it keep failing, save the project and reload the page.</p>
          <div className="flex gap-2">
            <Button onClick={() => this.setState({ failed: false })}>Try again</Button>
            <Button variant="outline" onClick={onLeave}>
              Back to Studio
            </Button>
          </div>
        </div>
      )
    }
    return (
      <Suspense fallback={<Skeleton aria-label="Opening Flow" className="size-full rounded-none" />}>
        <View {...props} />
      </Suspense>
    )
  }
}
