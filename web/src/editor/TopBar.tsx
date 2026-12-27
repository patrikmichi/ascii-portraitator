import { DownloadIcon, MoonIcon, Redo2Icon, Share2Icon, SunIcon, Undo2Icon } from 'lucide-react'
import { memo } from 'react'
import { Button } from '@/components/ui/button'
import type { Theme } from '@/lib/theme'
import { IconButton } from './IconButton'

const modifier = /Mac|iP(hone|ad)/.test(navigator.userAgent) ? '⌘' : 'Ctrl+'

interface Props {
  canUndo: boolean
  canRedo: boolean
  theme: Theme
  onUndo(): void
  onRedo(): void
  onTheme(): void
  onShare(): void
  /** Absent while there is no picture to export. */
  onExport: (() => void) | undefined
}

export const TopBar = memo(function TopBar({ canUndo, canRedo, theme, onUndo, onRedo, onTheme, onShare, onExport }: Props) {
  return (
    <header className="flex h-(--bar) shrink-0 items-center gap-3 border-b pr-3 pl-4.5">
      <div className="flex min-w-0 items-center gap-2.5">
        <svg viewBox="0 0 24 24" aria-hidden="true" className="size-6 shrink-0 fill-current narrow:hidden">
          <circle cx="7" cy="7" r="4" />
          <circle cx="17" cy="7" r="2.5" />
          <circle cx="7" cy="17" r="2.5" />
          <circle cx="17" cy="17" r="4" />
        </svg>
        <h1 className="truncate text-[0.9375rem] font-semibold tracking-tight">ASCII Portraitator</h1>
      </div>
      <div className="ml-auto flex items-center gap-1">
        <IconButton label="Undo" hint={`Undo (${modifier}Z)`} disabled={!canUndo} onClick={onUndo}>
          <Undo2Icon />
        </IconButton>
        <IconButton label="Redo" hint={`Redo (${modifier}Shift+Z)`} disabled={!canRedo} onClick={onRedo}>
          <Redo2Icon />
        </IconButton>
        <IconButton label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'} onClick={onTheme}>
          {theme === 'dark' ? <SunIcon /> : <MoonIcon />}
        </IconButton>
        <Button variant="ghost" className="text-foreground narrow:px-2" onClick={onShare}>
          <Share2Icon />
          <span className="narrow:sr-only">Share</span>
        </Button>
        <Button className="ml-1 narrow:px-2.5" disabled={!onExport} title={`Export (${modifier}E)`} onClick={onExport}>
          <DownloadIcon className="hidden narrow:block" />
          <span className="narrow:sr-only">Export</span>
        </Button>
      </div>
    </header>
  )
})
