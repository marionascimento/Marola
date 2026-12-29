import { Menu as MenuIcon } from 'lucide-react'
import { createContext, useContext, useEffect, useRef, type ReactNode } from 'react'
import type { Folder } from '../../shared/folders'
import { t, tc } from '../../shared/i18n'
import type { TemplateInfo } from '../../shared/templates'
import { formatClock } from './format'
import { Button, cn } from './ui'
import type { LiveStatus } from './use-live-meeting'

// App views: home, meeting in progress, questions, tasks, summary templates, settings, a folder
// ("folder:3") or a saved meeting (id).
export type View = 'home' | 'live' | 'ask' | 'tasks' | 'templates' | 'settings' | `folder:${number}` | number

export function folderView(id: number): View {
  return `folder:${id}`
}

// Id of the open folder, or null in another view.
export function viewFolder(view: View): number | null {
  return typeof view === 'string' && view.startsWith('folder:') ? Number(view.slice(7)) : null
}

// Without the title bar, the macOS window buttons sit in the top left corner: over the sidebar or, when it
// becomes a drawer, over the top bar.
const isMac = navigator.userAgent.includes('Macintosh')

export interface Shell {
  view: View
  // Below 768 px the sidebar becomes a drawer.
  openDrawer(): void
  // Sidebar collapsed to the icon rail: the button that opens it sits over the start of the top bar.
  sidebarCollapsed: boolean
  navigate(view: View): void
  recording: { status: LiveStatus; elapsedSec: number }
  // Summary templates (built-in and custom) and folders, always up to date.
  templates: TemplateInfo[]
  folders: Folder[]
  // Opens the new folder dialog; returns the created folder, or null if the user gave up.
  createFolder(): Promise<Folder | null>
  // Opens the summary templates in a dialog, from a template picker: `onApply` uses the chosen one.
  openTemplates(options: { selected?: string; onApply(id: string): void }): void
}

export const ShellContext = createContext<Shell | null>(null)

export function useShell(): Shell {
  const shell = useContext(ShellContext)
  if (!shell) throw new Error('useShell used outside ShellContext')
  return shell
}

// Checks what changes outside the app (a permission granted in System Settings, another app opened): on
// mount, when the window regains focus and when the page becomes visible again, with no polling while it is
// open.
export function useWindowReturn(check: () => void): void {
  const latest = useRef(check)
  useEffect(() => {
    latest.current = check
  })
  useEffect(() => {
    const run = (): void => latest.current()
    const onVisibility = (): void => {
      if (document.visibilityState === 'visible') run()
    }
    run()
    window.addEventListener('focus', run)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.removeEventListener('focus', run)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [])
}

// Top bar of each view: drags the window, opens the sidebar (a drawer in narrow windows) and holds the
// actions of the view. `plain` removes the background and the border (home view).
export function PageBar({
  children,
  actions,
  plain = false
}: {
  children?: ReactNode
  actions?: ReactNode
  plain?: boolean
}): React.JSX.Element {
  const shell = useShell()
  const { status, elapsedSec } = shell.recording
  return (
    <header
      className={cn(
        'app-drag sticky top-0 z-30 flex h-14 shrink-0 items-center gap-2 px-4',
        // With the sidebar collapsed, the button that opens it takes the start of the bar.
        shell.sidebarCollapsed ? 'md:pl-12 md:pr-6' : 'md:px-6',
        !plain && 'border-b border-border bg-background/85 backdrop-blur',
        isMac && 'max-md:pl-[84px]'
      )}
    >
      <Button variant="ghost" size="icon-sm" className="-ml-1.5 md:hidden" aria-label={t('Open the menu')} onClick={shell.openDrawer}>
        <MenuIcon />
      </Button>
      <div className="flex min-w-0 flex-1 items-center gap-2">{children}</div>
      {/* With the sidebar in the drawer, the meeting in progress is one tap away. */}
      {status !== 'idle' && shell.view !== 'live' && (
        <button
          onClick={() => shell.navigate('live')}
          className="inline-flex h-8 shrink-0 items-center gap-2 rounded-full border border-coral/30 bg-coral-soft px-3 text-[12.5px] font-semibold tabular-nums text-coral md:hidden"
        >
          <span className="pulse-dot size-2 rounded-full bg-coral" aria-hidden />
          {status === 'live' ? formatClock(elapsedSec) : tc('noun', 'Recording')}
        </button>
      )}
      {actions && <div className="flex shrink-0 items-center gap-1">{actions}</div>}
    </header>
  )
}
