import { PauseIcon, PlayIcon } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { Button } from '@/components/ui/button'
import type { Clock } from './clock'
import { frameAt, frameCount, previewFps } from './recipe'
import { usePlaying } from './useClock'

/** Play and pause, and the loop as a track that can be dragged or stepped a frame at a time. */
export function PlayBar({ clock, seconds, className = '' }: { clock: Clock; seconds: number; className?: string }) {
  const playing = usePlaying(clock)
  const track = useRef<HTMLInputElement>(null)
  const read = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    let frame: number | undefined
    // Put on the page by hand: it moves every frame.
    const show = () => {
      const index = frameAt(clock.time() ?? 0, seconds)
      const at = `${(index / previewFps).toFixed(2)} of ${seconds} s`
      track.current!.value = String(index)
      track.current!.setAttribute('aria-valuetext', at)
      read.current!.textContent = at
      if (clock.playing()) frame = requestAnimationFrame(show)
    }
    const changed = () => {
      if (frame !== undefined) cancelAnimationFrame(frame)
      show()
    }
    changed()
    const off = clock.subscribe(changed)
    return () => {
      off()
      if (frame !== undefined) cancelAnimationFrame(frame)
    }
  }, [clock, seconds])

  return (
    <div data-testid="playback" className={`flex w-full max-w-md items-center gap-2 ${className}`}>
      <Button variant="outline" size="icon" aria-label={playing ? 'Pause' : 'Play'} className="shrink-0 bg-background" onClick={clock.toggle}>
        {playing ? <PauseIcon /> : <PlayIcon />}
      </Button>
      <input
        ref={track}
        type="range"
        aria-label="Time"
        min={0}
        max={frameCount(seconds) - 1}
        step={1}
        defaultValue={0}
        className="h-6 min-w-0 flex-1 cursor-pointer accent-foreground pointer-coarse:h-11"
        onChange={(event) => clock.seek(Number(event.target.value) / previewFps)}
      />
      <span ref={read} aria-hidden="true" className="w-22 shrink-0 text-right font-mono text-xs text-muted-foreground tabular-nums" />
    </div>
  )
}
