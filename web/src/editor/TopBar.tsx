import {
  ClipboardCopyIcon,
  ClipboardPasteIcon,
  CropIcon,
  EllipsisVerticalIcon,
  FolderOpenIcon,
  KeyboardIcon,
  MoonIcon,
  Redo2Icon,
  SaveIcon,
  TypeIcon,
  Share2Icon,
  SquareSplitHorizontalIcon,
  SunIcon,
  Undo2Icon,
  ZoomInIcon,
  ZoomOutIcon,
  ClipboardIcon,
  RotateCcwIcon,
  Trash2Icon,
} from 'lucide-react'
import { memo } from 'react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Separator } from '@/components/ui/separator'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useMedia } from '@/lib/media'
import type { Theme } from '@/lib/theme'
import { IconButton } from './IconButton'
import { modifier } from './shortcuts'
import { maxZoom, minZoom, stepped } from './view'

interface Props {
  canUndo: boolean
  canRedo: boolean
  /** Studio or the graph. Absent where there is no room for the graph, and no choice. */
  mode: 'studio' | 'flow'
  onMode(mode: 'studio' | 'flow'): void
  theme: Theme
  /** The photo is laid over part of the artwork. Absent while there is nothing to compare. */
  comparing: boolean | undefined
  onCompare(on: boolean): void
  /** Whether the crop is being set on the stage. Absent while there is no picture. */
  cropping: boolean | undefined
  /** Starts setting the crop, or keeps what was set. */
  onCrop(): void
  /** Adds a text. Absent without a picture, or where it holds all the texts it can. */
  onText: (() => void) | undefined
  /** Screen pixels for each picture pixel. Absent while there is no picture. */
  zoom: number | undefined
  /** Without a level the picture fits the stage. */
  onZoom(zoom: number | undefined): void
  onUndo(): void
  onRedo(): void
  onTheme(): void
  onShare(): void
  onOpenProject(): void
  /** Absent while there is no picture. */
  onSaveProject: (() => void) | undefined
  onImportLook(): void
  onCopySettings(): void
  onPasteSettings(): void
  /** Absent while there is nothing to reset. */
  onResetAll: (() => void) | undefined
  /** The name of the shown style where there are several, which share the adjustments. */
  resetStyle: string | undefined
  onShortcuts(): void
  onClearKept(): void
}

const modes = [
  { value: 'studio', label: 'Studio' },
  { value: 'flow', label: 'Flow' },
] as const

const keys = (...rest: string[]) => [modifier, ...rest].join('+')

export const TopBar = memo(function TopBar(props: Props) {
  const { canUndo, canRedo, theme, comparing, onCompare, onUndo, onRedo, onTheme, onShare, zoom, onZoom } = props
  const flowing = props.mode === 'flow'
  const other = modes.find(({ value }) => value !== props.mode)!
  // Too narrow for every button at the size a finger needs: the theme and sharing move into the menu,
  // and the two modes take turns in one button.
  const compact = useMedia('(width < 400px)')
  const themeLabel = theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'
  const themeIcon = theme === 'dark' ? <SunIcon /> : <MoonIcon />
  return (
    <header className="grid h-(--bar) shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-2 border-b px-3 narrow:grid-cols-[auto_1fr_auto] narrow:gap-1">
      <div className="flex min-w-0 items-center gap-2.5 pl-1">
        <svg viewBox="0 0 24 24" aria-hidden="true" className={`size-5 shrink-0 fill-current ${compact ? 'hidden' : ''}`}>
          <circle cx="7" cy="7" r="4" />
          <circle cx="17" cy="7" r="2.5" />
          <circle cx="7" cy="17" r="2.5" />
          <circle cx="17" cy="17" r="4" />
        </svg>
        <h1 className="sr-only">ASCII Portraitator</h1>
        {compact ? (
          <Button variant="outline" className="px-2.5 text-xs" onClick={() => props.onMode(other.value)}>
            {other.label}
          </Button>
        ) : (
          <ToggleGroup
            aria-label="Mode"
            spacing={0}
            className="ml-2 shrink-0 rounded-lg bg-muted p-0.5"
            value={[props.mode]}
            // Pressing the pressed one again keeps it.
            onValueChange={(next) => next[0] && props.onMode(next[0] as 'studio' | 'flow')}
          >
            {modes.map(({ value, label }) => (
              <ToggleGroupItem key={value} value={value} className="h-7 rounded-md! px-2.5 text-xs text-muted-foreground aria-pressed:bg-background aria-pressed:text-foreground">
                {label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        )}
      </div>
      <div role="toolbar" aria-label="Tools" className="flex items-center justify-center gap-0.5 narrow:gap-0">
        <div className="flex items-center narrow:hidden">
          <IconButton
            label="Zoom out"
            hint={`Zoom out (${keys('-')})`}
            disabled={zoom === undefined || zoom <= minZoom}
            onClick={() => onZoom(stepped(zoom!, -1))}
          >
            <ZoomOutIcon />
          </IconButton>
          <DropdownMenu>
            <DropdownMenuTrigger
              disabled={zoom === undefined}
              // The name holds what the button shows, so that it can be asked for by saying it.
              aria-label={zoom === undefined ? 'Zoom level' : `Zoom level ${Math.round(zoom * 100)}%`}
              render={<Button variant="ghost" className="w-16 px-0 font-mono text-xs tabular-nums" />}
            >
              {zoom === undefined ? '–' : `${Math.round(zoom * 100)}%`}
            </DropdownMenuTrigger>
            <DropdownMenuContent align="center">
              <DropdownMenuItem onClick={() => onZoom(undefined)}>Fit</DropdownMenuItem>
              {[0.5, 1, 2].map((level) => (
                <DropdownMenuItem key={level} onClick={() => onZoom(level)}>
                  {level * 100}%
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <IconButton
            label="Zoom in"
            hint={`Zoom in (${keys('+')})`}
            disabled={zoom === undefined || zoom >= maxZoom}
            onClick={() => onZoom(stepped(zoom!, 1))}
          >
            <ZoomInIcon />
          </IconButton>
          <Separator orientation="vertical" className="mx-1.5 h-5 data-vertical:self-center" />
        </div>
        {/* Studio's tools have no use on the canvas, whose own bar is at the bottom. */}
        {!flowing && (
          <>
            <IconButton label="Crop" aria-pressed={props.cropping === true} disabled={props.cropping === undefined} onClick={props.onCrop}>
              <CropIcon />
            </IconButton>
            <IconButton className="narrow:hidden" label="Add text" hint="Add text (T)" aria-keyshortcuts="T" disabled={!props.onText} onClick={props.onText}>
              <TypeIcon />
            </IconButton>
            <IconButton
         
              label="Compare"
              hint="Compare with the photo"
              aria-pressed={comparing === true}
              disabled={comparing === undefined}
              onClick={() => onCompare(!comparing)}
            >
              <SquareSplitHorizontalIcon />
            </IconButton>
            <Separator orientation="vertical" className="mx-1.5 h-5 data-vertical:self-center narrow:mx-0.5" />
          </>
        )}
        <IconButton label="Undo" hint={`Undo (${keys('Z')})`} disabled={!canUndo} onClick={onUndo}>
          <Undo2Icon />
        </IconButton>
        <IconButton label="Redo" hint={`Redo (${keys('Shift', 'Z')})`} disabled={!canRedo} onClick={onRedo}>
          <Redo2Icon />
        </IconButton>
      </div>
      <div className="flex items-center justify-end gap-0.5">
        {!compact && (
          <>
            <IconButton label={themeLabel} onClick={onTheme}>
              {themeIcon}
            </IconButton>
            <Button variant="ghost" className="text-foreground narrow:w-(--control) narrow:px-0 short:w-(--control) short:px-0" onClick={onShare}>
              <Share2Icon />
              <span className="narrow:sr-only short:sr-only">Share</span>
            </Button>
          </>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label="Main menu" />}>
            <EllipsisVerticalIcon />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {compact && (
              <>
                <DropdownMenuItem onClick={onShare}>
                  <Share2Icon />
                  Share
                </DropdownMenuItem>
                <DropdownMenuItem onClick={onTheme}>
                  {themeIcon}
                  {themeLabel}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
              </>
            )}
            <DropdownMenuItem onClick={props.onOpenProject}>
              <FolderOpenIcon />
              Open project
            </DropdownMenuItem>
            <DropdownMenuItem disabled={!props.onSaveProject} onClick={props.onSaveProject}>
              <SaveIcon />
              Save project
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={props.onImportLook}>
              <ClipboardPasteIcon />
              Import look
            </DropdownMenuItem>
            <DropdownMenuItem onClick={props.onCopySettings}>
              <ClipboardCopyIcon />
              Copy settings
            </DropdownMenuItem>
            <DropdownMenuItem onClick={props.onPasteSettings}>
              <ClipboardIcon />
              Paste settings
            </DropdownMenuItem>
            <DropdownMenuItem disabled={!props.onResetAll} onClick={props.onResetAll}>
              <RotateCcwIcon />
              {props.resetStyle ? `Reset ${props.resetStyle}, and the adjustments of all` : 'Reset everything'}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={props.onShortcuts}>
              <KeyboardIcon />
              Keyboard shortcuts
            </DropdownMenuItem>
            <DropdownMenuItem onClick={props.onClearKept}>
              <Trash2Icon />
              Remove kept work
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  )
})
