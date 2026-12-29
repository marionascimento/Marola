import {
  ArrowUpRight,
  BroomSparkles,
  ChevronDown,
  FileText,
  FolderInput,
  Home,
  ListTodo,
  MessageCircle,
  Mic,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Plus,
  Search,
  Settings,
  Square,
  Trash2,
  X
} from 'lucide-react'
import { useEffect, useRef, useState, type CSSProperties, type DragEvent, type ReactNode, type Ref } from 'react'
import type { Folder } from '../../../shared/folders'
import { isMac, SEARCH_SHORTCUT } from '../platform'
import { t, tn } from '../../../shared/i18n'
import type { MeetingSummary, Settings as AppSettings } from '../../../shared/types'
import { formatClock } from '../format'
import { readPreference, useOpenPreference, writePreference } from '../preferences'
import { folderView, useShell, type View } from '../shell'
import { Button, cn, Spinner, Tooltip, WaveBars } from '../ui'
import { useLiveLevels, type LiveMeeting } from '../use-live-meeting'
import { MarolaMark, MarolaWordmark } from './Brand'
import { FolderIcon } from './FolderIcon'
import { MEETING_DRAG_TYPE } from './MeetingList'

const navItem =
  'flex h-8 w-full min-w-0 items-center gap-2.5 rounded-md px-2.5 text-left text-[13.5px] font-medium text-sidebar-foreground transition-colors hover:bg-sidebar-accent [&_svg]:size-4 [&_svg]:shrink-0'
const navActive = 'bg-sidebar-accent text-foreground'

// Width of the open sidebar, changed by dragging its right edge (from 768 px up).
const WIDTH_KEY = 'marola:sidebar-width'
const MIN_WIDTH = 220
const DEFAULT_WIDTH = 256
const MAX_WIDTH = 440

export interface SidebarSize {
  width: number
  // The edge is being dragged: the sidebar and the collapse button follow without animation.
  resizing: boolean
  setWidth(width: number): void
  setResizing(resizing: boolean): void
}

// The width is remembered when the app reopens; it is saved when the edge is released, not on every pixel.
export function useSidebarSize(): SidebarSize {
  const [width, setWidth] = useState(() => clampWidth(Number(readPreference(WIDTH_KEY)) || DEFAULT_WIDTH))
  const [resizing, setResizing] = useState(false)

  useEffect(() => {
    if (!resizing) writePreference(WIDTH_KEY, String(width))
  }, [width, resizing])

  return { width, resizing, setWidth: (next) => setWidth(clampWidth(next)), setResizing }
}

function clampWidth(width: number): number {
  return Math.round(Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, width)))
}

export function Sidebar({
  view,
  onNavigate,
  live,
  onStop,
  recent,
  query,
  onQuery,
  searchRef,
  collapsed,
  width,
  resizing,
  drawer,
  onCloseDrawer,
  onSearch,
  onDelete,
  canDelete,
  onNewFolder,
  onEditFolder,
  onMoveMeeting,
  settingsVersion,
  openTasks
}: {
  view: View
  onNavigate(view: View): void
  live: LiveMeeting
  onStop(): void
  recent: MeetingSummary[]
  query: string
  onQuery(query: string): void
  searchRef: Ref<HTMLInputElement>
  // Collapsed to a rail with icons only (from 768 px up).
  collapsed: boolean
  // Width of the open sidebar (useSidebarSize) and whether its edge is being dragged.
  width: number
  resizing: boolean
  // Open as a drawer, in narrow windows. SidebarToggle opens and collapses the fixed sidebar.
  drawer: boolean
  onCloseDrawer(): void
  // Opens the sidebar and goes to the search.
  onSearch(): void
  // Deletes a recent meeting (asks for confirmation), when `canDelete` allows it.
  onDelete(meeting: MeetingSummary): void
  canDelete(meeting: MeetingSummary): boolean
  onNewFolder(): void
  onEditFolder(folder: Folder): void
  // A meeting dragged and dropped onto a folder.
  onMoveMeeting(meetingId: number, folderId: number): void
  // Changes with the settings: the AI warning in the footer reloads.
  settingsVersion: number
  // Open tasks in the "Mine" list, shown next to "Tasks".
  openTasks: number
}): React.JSX.Element {
  const { folders } = useShell()
  const accountMissing = useAccountMissing(settingsVersion)
  const rail = collapsed && !drawer
  return (
    <aside
      id="sidebar"
      aria-label={t('Menu')}
      style={{ '--sidebar-w': `${width}px` } as CSSProperties}
      className={cn(
        'relative shrink-0 flex-col overflow-hidden border-r border-sidebar-border bg-sidebar',
        drawer ? 'animate-slide-in fixed inset-y-0 left-0 z-50 flex w-72 max-w-[85vw] shadow-float' : 'hidden',
        'md:relative md:z-auto md:flex md:max-w-none md:animate-none md:shadow-none',
        !resizing && 'md:transition-[width] md:duration-200 md:ease-out',
        rail ? 'md:w-24' : 'md:w-(--sidebar-w)'
      )}
    >
      {rail ? (
        <Rail
          view={view}
          onNavigate={onNavigate}
          live={live}
          onSearch={onSearch}
          folders={folders}
          onMoveMeeting={onMoveMeeting}
          accountMissing={accountMissing}
          openTasks={openTasks}
        />
      ) : (
        <div className="animate-fade-in flex h-full w-full min-w-0 flex-col md:w-(--sidebar-w) md:shrink-0">
          {/* Strip for the macOS window buttons; the logo sits right below them. */}
          {isMac && <div className="app-drag h-10 shrink-0" aria-hidden />}
          <div className="app-drag flex h-12 shrink-0 items-center gap-2 px-4">
            <button onClick={() => onNavigate('home')} aria-label={t('Home')} className="rounded-md">
              <MarolaWordmark />
            </button>
          </div>

          <div className="space-y-2 px-3">
            <label className="flex h-9 items-center gap-2 rounded-md border border-sidebar-border bg-card px-2.5 text-muted-foreground shadow-soft focus-within:border-ring">
              <Search className="size-4 shrink-0" />
              <input
                id="meeting-search"
                ref={searchRef}
                type="search"
                value={query}
                placeholder={t('Search meetings')}
                onChange={(event) => onQuery(event.target.value)}
                className="w-full min-w-0 bg-transparent text-[13.5px] text-foreground outline-none placeholder:text-subtle [&::-webkit-search-cancel-button]:hidden"
              />
              {query ? (
                <button onClick={() => onQuery('')} aria-label={t('Clear the search')} className="text-subtle hover:text-foreground">
                  <X className="size-3.5" />
                </button>
              ) : (
                <kbd className="rounded border border-border bg-muted px-1 text-[10px] font-medium">{SEARCH_SHORTCUT}</kbd>
              )}
            </label>

            {live.status === 'idle' ? (
              <Button id="new-meeting" variant="record" className="w-full" onClick={() => onNavigate('live')}>
                <Mic />
                {t('New meeting')}
              </Button>
            ) : (
              <RecordingCard live={live} onOpen={() => onNavigate('live')} onStop={onStop} />
            )}
          </div>

          <nav className="mt-5 space-y-0.5 px-3" aria-label={t('Main')}>
            <button id="nav-home" className={cn(navItem, view === 'home' && navActive)} onClick={() => onNavigate('home')}>
              <Home /> {t('Home')}
            </button>
            <button id="ask-all" className={cn(navItem, view === 'ask' && navActive)} onClick={() => onNavigate('ask')}>
              <MessageCircle /> {t('Ask your meetings')}
            </button>
            <button id="nav-tasks" className={cn(navItem, view === 'tasks' && navActive)} onClick={() => onNavigate('tasks')}>
              <ListTodo /> {t('Tasks')}
              {openTasks > 0 && (
                <span
                  className="ml-auto text-[12px] font-semibold tabular-nums text-subtle"
                  aria-label={tn(openTasks, '{count} open task', '{count} open tasks')}
                >
                  {openTasks}
                </span>
              )}
            </button>
          </nav>

          {/* Folders and recent meetings scroll together when they do not fit. */}
          <div className="mt-6 min-h-0 flex-1 overflow-y-auto pb-3">
            <SidebarSection
              id="folders"
              title={t('Folders')}
              openOnDrag
              action={
                <button
                  id="folder-new"
                  onClick={onNewFolder}
                  aria-label={t('New folder')}
                  title={t('New folder')}
                  className="inline-flex size-6 items-center justify-center rounded text-subtle transition-colors hover:bg-sidebar-accent hover:text-foreground"
                >
                  <Plus className="size-3.5" />
                </button>
              }
            >
              <ul id="folder-list" className="space-y-0.5 px-3">
                {folders.map((folder) => (
                  <FolderItem
                    key={folder.id}
                    folder={folder}
                    active={view === folderView(folder.id)}
                    onOpen={() => onNavigate(folderView(folder.id))}
                    onEdit={() => onEditFolder(folder)}
                    onDropMeeting={(meetingId) => onMoveMeeting(meetingId, folder.id)}
                  />
                ))}
                {folders.length === 0 && (
                  <li>
                    <button className={cn(navItem, 'font-normal text-subtle')} onClick={onNewFolder}>
                      <Plus /> {t('New folder')}
                    </button>
                  </li>
                )}
              </ul>
            </SidebarSection>

            {recent.length > 0 && (
              <SidebarSection id="recent" title={t('Recent')} className="pt-5">
                <ul id="recent-list" className="space-y-0.5 px-3">
                  {recent.slice(0, 12).map((meeting) => {
                    const title = meeting.title ?? t('Untitled meeting')
                    const deletable = canDelete(meeting)
                    // No folder (and already finished): the icon changes so the user can spot what is left
                    // to file.
                    const unfiled = meeting.folderId === null && meeting.endedAt !== null
                    return (
                      <li key={meeting.id} data-recent={meeting.id} data-unfiled={unfiled || undefined} className="group/recent relative">
                        <button
                          className={cn(navItem, 'font-normal', deletable && 'pr-8', view === meeting.id && navActive)}
                          onClick={() => onNavigate(meeting.id)}
                          title={unfiled ? `${title}\n${t('No folder: drag it to a folder')}` : title}
                          draggable
                          onDragStart={(event) => {
                            event.dataTransfer.setData(MEETING_DRAG_TYPE, String(meeting.id))
                            event.dataTransfer.effectAllowed = 'move'
                          }}
                        >
                          {unfiled ? <FolderInput className="text-warning" /> : <FileText className="text-subtle" />}
                          <span className="truncate">
                            {unfiled && <span className="sr-only">{t('No folder')}: </span>}
                            {title}
                          </span>
                          {meeting.endedAt === null && (
                            <span className="pulse-dot ml-auto size-1.5 shrink-0 rounded-full bg-coral" />
                          )}
                        </button>
                        {deletable && (
                          <button
                            onClick={() => onDelete(meeting)}
                            aria-label={t('Delete {title}', { title })}
                            title={t('Delete the meeting')}
                            className="absolute right-1 top-1/2 inline-flex size-6 -translate-y-1/2 items-center justify-center rounded text-subtle opacity-0 transition-opacity hover:bg-destructive/8 hover:text-destructive focus-visible:opacity-100 group-hover/recent:opacity-100"
                          >
                            <Trash2 className="size-3.5" />
                          </button>
                        )}
                      </li>
                    )
                  })}
                </ul>
              </SidebarSection>
            )}
          </div>

          {/* Icon-only shortcuts; the name shows on hover. */}
          <div className="flex items-center gap-1 border-t border-sidebar-border px-4 py-2">
            <Tooltip label={t('Summary templates')}>
              <IconButton
                id="nav-templates"
                label={t('Summary templates')}
                active={view === 'templates'}
                onClick={() => onNavigate('templates')}
              >
                <BroomSparkles />
              </IconButton>
            </Tooltip>
            <Tooltip label={settingsLabel(accountMissing)}>
              <IconButton
                id="nav-settings"
                label={settingsLabel(accountMissing)}
                active={view === 'settings'}
                dot={accountMissing}
                onClick={() => onNavigate('settings')}
              >
                <Settings />
              </IconButton>
            </Tooltip>
          </div>
        </div>
      )}
      {/* Closes the drawer, on the logo row and aligned right with the search. It comes after the content on
          purpose: Electron builds the window drag regions in page order, and a later drag region would swallow
          the click (it works from DevTools, but not with the mouse). */}
      {drawer && (
        <Button
          variant="ghost"
          size="icon-sm"
          className="absolute right-3 top-12 z-10 [-webkit-app-region:no-drag]"
          onClick={onCloseDrawer}
          aria-label={t('Close the menu')}
          title={t('Close the menu')}
        >
          <X />
        </Button>
      )}
    </aside>
  )
}

// Opens and collapses the fixed sidebar (from 768 px up), on the row of the macOS window buttons. With the
// sidebar open, it sits on its right side, aligned with the search; when collapsing, it slides with the
// sidebar to just past the edge of the 96 px rail, over the start of the top bar, which makes room for it.
// That is why it lives outside the sidebar, which clips its overflow, and after the page in App, for the
// same reason as the drawer button: a later drag region would swallow the click.
export function SidebarToggle({
  collapsed,
  width,
  resizing,
  onToggle
}: {
  collapsed: boolean
  width: number
  resizing: boolean
  onToggle(): void
}): React.JSX.Element {
  const label = collapsed ? t('Open the sidebar') : t('Collapse the sidebar')
  return (
    <div
      // Open: the sidebar width, minus 12 for the search margin and 32 for the button.
      style={{ left: collapsed ? 100 : width - 44 }}
      className={cn(
        // Same duration and curve as the sidebar width; while dragging the edge, it follows without
        // animation.
        'fixed top-[11px] z-40 hidden md:block',
        !resizing && 'transition-[left] duration-200 ease-out'
      )}
    >
      <Button
        id="sidebar-toggle"
        variant="ghost"
        size="icon-sm"
        className="[-webkit-app-region:no-drag]"
        onClick={onToggle}
        aria-label={label}
        title={label}
      >
        {collapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
      </Button>
    </div>
  )
}

// Handle on the right edge of the open sidebar (from 768 px up): dragging changes the width, a double click
// restores the default and the arrow keys move it by 16 px. It lives outside the sidebar, which clips its
// overflow, to catch both sides of the edge, and after the page in App, for the same reason as
// SidebarToggle.
export function SidebarResizer({ size }: { size: SidebarSize }): React.JSX.Element {
  const drag = useRef<{ x: number; width: number } | null>(null)

  function end(): void {
    drag.current = null
    size.setResizing(false)
  }

  return (
    <div
      id="sidebar-resize"
      role="separator"
      aria-orientation="vertical"
      aria-label={t('Sidebar width')}
      aria-valuemin={MIN_WIDTH}
      aria-valuemax={MAX_WIDTH}
      aria-valuenow={size.width}
      tabIndex={0}
      title={t('Drag to change the sidebar width (double-click restores the default)')}
      style={{ left: size.width - 4 }}
      className="group/resize fixed inset-y-0 z-30 hidden w-2 cursor-col-resize touch-none outline-none [-webkit-app-region:no-drag] md:block"
      onPointerDown={(event) => {
        if (event.button !== 0) return
        event.preventDefault()
        event.currentTarget.setPointerCapture(event.pointerId)
        drag.current = { x: event.clientX, width: size.width }
        size.setResizing(true)
      }}
      onPointerMove={(event) => {
        if (drag.current) size.setWidth(drag.current.width + event.clientX - drag.current.x)
      }}
      onPointerUp={end}
      onPointerCancel={end}
      onDoubleClick={() => size.setWidth(DEFAULT_WIDTH)}
      onKeyDown={(event) => {
        const step = event.key === 'ArrowLeft' ? -16 : event.key === 'ArrowRight' ? 16 : 0
        if (!step) return
        event.preventDefault()
        size.setWidth(size.width + step)
      }}
    >
      {/* The line lights up over the sidebar border. */}
      <span
        aria-hidden
        className={cn(
          'absolute inset-y-0 left-[3px] w-0.5 transition-colors group-hover/resize:bg-ring/60 group-focus-visible/resize:bg-ring',
          size.resizing && 'bg-ring'
        )}
      />
    </div>
  )
}

// Folders and recent meetings open and close from their title, remembered when the app reopens (the height
// animates as in the meeting sections). With `openOnDrag`, a meeting dragged over the closed title opens
// the section, so there is somewhere to drop it.
function SidebarSection({
  id,
  title,
  action,
  openOnDrag = false,
  className,
  children
}: {
  id: string
  title: string
  // Button to the right of the title, such as "New folder".
  action?: ReactNode
  openOnDrag?: boolean
  className?: string
  children: ReactNode
}): React.JSX.Element {
  const [open, toggle] = useOpenPreference(`marola:sidebar-section:${id}`)
  return (
    <section className={className}>
      <div className="mb-1.5 flex h-6 items-center justify-between pl-5.5 pr-3">
        <button
          id={`sidebar-${id}-toggle`}
          aria-expanded={open}
          aria-controls={`sidebar-${id}`}
          onClick={toggle}
          onDragOver={(event) => {
            if (openOnDrag && !open && event.dataTransfer.types.includes(MEETING_DRAG_TYPE)) toggle()
          }}
          title={open
              ? t('Collapse {section}', { section: title.toLowerCase() })
              : t('Show {section}', { section: title.toLowerCase() })}
          className="group flex h-full items-center gap-1 rounded text-left"
        >
          <span className="eyebrow transition-colors group-hover:text-foreground">{title}</span>
          <ChevronDown
            aria-hidden
            className={cn('size-3 text-subtle transition-transform duration-200', !open && '-rotate-90')}
          />
        </button>
        {action}
      </div>
      {/* Closed content stays out of the tab order. */}
      <div
        id={`sidebar-${id}`}
        inert={!open}
        className={cn('grid transition-[grid-template-rows] duration-200 ease-out', open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]')}
      >
        <div className="min-h-0 overflow-hidden">{children}</div>
      </div>
    </section>
  )
}

// Drop of a dragged meeting (from the lists or the recent ones) onto a folder.
function useMeetingDrop(onDropMeeting: (meetingId: number) => void): {
  over: boolean
  handlers: {
    onDragOver(event: DragEvent): void
    onDragLeave(): void
    onDrop(event: DragEvent): void
  }
} {
  const [over, setOver] = useState(false)
  return {
    over,
    handlers: {
      onDragOver: (event) => {
        if (!event.dataTransfer.types.includes(MEETING_DRAG_TYPE)) return
        event.preventDefault()
        event.dataTransfer.dropEffect = 'move'
        setOver(true)
      },
      onDragLeave: () => setOver(false),
      onDrop: (event) => {
        setOver(false)
        const meetingId = Number(event.dataTransfer.getData(MEETING_DRAG_TYPE))
        if (meetingId) {
          event.preventDefault()
          onDropMeeting(meetingId)
        }
      }
    }
  }
}

function FolderItem({
  folder,
  active,
  onOpen,
  onEdit,
  onDropMeeting
}: {
  folder: Folder
  active: boolean
  onOpen(): void
  onEdit(): void
  onDropMeeting(meetingId: number): void
}): React.JSX.Element {
  const { over, handlers } = useMeetingDrop(onDropMeeting)
  return (
    <li className="group/folder relative" data-folder={folder.id} {...handlers}>
      <button
        className={cn(
          navItem,
          'pr-8 font-normal',
          active && navActive,
          over && 'bg-coral-soft text-foreground ring-1 ring-coral/40'
        )}
        onClick={onOpen}
        title={folder.description || folder.name}
      >
        <FolderIcon icon={folder.icon} color={folder.color} />
        <span className="truncate">{folder.name}</span>
        <span className="ml-auto text-[11px] tabular-nums text-subtle transition-opacity group-hover/folder:opacity-0">
          {folder.meetings}
        </span>
      </button>
      <button
        onClick={onEdit}
        aria-label={t('Edit the folder {name}', { name: folder.name })}
        title={t('Edit the folder')}
        className="absolute right-1 top-1/2 inline-flex size-6 -translate-y-1/2 items-center justify-center rounded text-subtle opacity-0 transition-opacity hover:bg-sidebar-accent hover:text-foreground focus-visible:opacity-100 group-hover/folder:opacity-100"
      >
        <Pencil className="size-3.5" />
      </button>
    </li>
  )
}

// Collapsed sidebar: only the icons, with the name on hover. The 96 px keep the macOS window buttons
// centered in the rail (they span about 17.5 to 77.5 px from the edge).
function Rail({
  view,
  onNavigate,
  live,
  onSearch,
  folders,
  onMoveMeeting,
  accountMissing,
  openTasks
}: {
  view: View
  onNavigate(view: View): void
  live: LiveMeeting
  onSearch(): void
  folders: Folder[]
  onMoveMeeting(meetingId: number, folderId: number): void
  accountMissing: boolean
  openTasks: number
}): React.JSX.Element {
  return (
    <div className="animate-fade-in flex h-full w-24 shrink-0 flex-col items-center">
      {isMac && <div className="app-drag h-10 w-full shrink-0" aria-hidden />}
      {/* The logo stays at the top of the collapsed sidebar, as the mark only. */}
      <div className="app-drag flex h-12 w-full shrink-0 items-center justify-center">
        <Tooltip label={t('Home')} side="right">
          <button onClick={() => onNavigate('home')} aria-label={t('Home')} className="rounded-lg">
            <MarolaMark />
          </button>
        </Tooltip>
      </div>
      <div className="mt-1 flex flex-col items-center gap-2">
        <RailButton label={`${t('Search meetings')} (${SEARCH_SHORTCUT})`} onClick={onSearch}>
          <Search />
        </RailButton>
        {live.status === 'idle' ? (
          <Tooltip label={t('New meeting')} side="right">
            <Button id="new-meeting" variant="record" size="icon" aria-label={t('New meeting')} onClick={() => onNavigate('live')}>
              <Mic />
            </Button>
          </Tooltip>
        ) : (
          <Tooltip label={t('Meeting in progress')} side="right">
            <button
              onClick={() => onNavigate('live')}
              aria-label={t('Open the meeting in progress')}
              className="flex w-14 flex-col items-center gap-1 rounded-lg border border-sidebar-border bg-card py-2 shadow-soft"
            >
              <span className={cn('size-2 rounded-full bg-coral', live.status === 'live' && 'pulse-dot')} aria-hidden />
              <span className="text-[11px] font-semibold tabular-nums text-foreground">
                {live.status === 'live' ? formatClock(live.elapsedSec) : <Spinner className="size-3" />}
              </span>
            </button>
          </Tooltip>
        )}
      </div>
      <nav className="mt-5 flex flex-col items-center gap-1" aria-label={t('Main')}>
        <RailButton id="nav-home" label={t('Home')} active={view === 'home'} onClick={() => onNavigate('home')}>
          <Home />
        </RailButton>
        <RailButton id="ask-all" label={t('Ask your meetings')} active={view === 'ask'} onClick={() => onNavigate('ask')}>
          <MessageCircle />
        </RailButton>
        <RailButton
          id="nav-tasks"
          label={openTasks > 0 ? t('Tasks ({count} open)', { count: openTasks }) : t('Tasks')}
          active={view === 'tasks'}
          onClick={() => onNavigate('tasks')}
        >
          <ListTodo />
        </RailButton>
      </nav>
      {folders.length > 0 && (
        <div className="mt-4 flex w-full flex-col items-center gap-1 border-t border-sidebar-border pt-4">
          {folders.slice(0, 6).map((folder) => (
            <RailFolder
              key={folder.id}
              folder={folder}
              active={view === folderView(folder.id)}
              onOpen={() => onNavigate(folderView(folder.id))}
              onDropMeeting={(meetingId) => onMoveMeeting(meetingId, folder.id)}
            />
          ))}
        </div>
      )}
      <div className="mt-auto flex w-full flex-col items-center gap-1 border-t border-sidebar-border py-3">
        <RailButton
          id="nav-templates"
          label={t('Summary templates')}
          active={view === 'templates'}
          onClick={() => onNavigate('templates')}
        >
          <BroomSparkles />
        </RailButton>
        <RailButton
          id="nav-settings"
          label={settingsLabel(accountMissing)}
          active={view === 'settings'}
          dot={accountMissing}
          onClick={() => onNavigate('settings')}
        >
          <Settings />
        </RailButton>
      </div>
    </div>
  )
}

function RailFolder({
  folder,
  active,
  onOpen,
  onDropMeeting
}: {
  folder: Folder
  active: boolean
  onOpen(): void
  onDropMeeting(meetingId: number): void
}): React.JSX.Element {
  const { over, handlers } = useMeetingDrop(onDropMeeting)
  return (
    <div {...handlers} className={cn('rounded-md', over && 'bg-coral-soft ring-1 ring-coral/40')}>
      <RailButton label={folder.name} active={active} onClick={onOpen}>
        <FolderIcon icon={folder.icon} color={folder.color} />
      </RailButton>
    </div>
  )
}

function RailButton({
  id,
  label,
  active = false,
  dot = false,
  onClick,
  children
}: {
  id?: string
  label: string
  active?: boolean
  dot?: boolean
  onClick(): void
  children: ReactNode
}): React.JSX.Element {
  return (
    <Tooltip label={label} side="right">
      <IconButton id={id} label={label} active={active} dot={dot} onClick={onClick}>
        {children}
      </IconButton>
    </Tooltip>
  )
}

// Icon-only sidebar button; the name goes in the surrounding Tooltip and to the screen reader. `dot` marks
// a warning (coral dot in the corner).
function IconButton({
  id,
  label,
  active = false,
  dot = false,
  onClick,
  children
}: {
  id?: string
  label: string
  active?: boolean
  dot?: boolean
  onClick(): void
  children: ReactNode
}): React.JSX.Element {
  return (
    <button
      id={id}
      onClick={onClick}
      aria-label={label}
      className={cn(
        'relative inline-flex size-9 items-center justify-center rounded-md text-sidebar-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground [&_svg]:size-4',
        active && navActive
      )}
    >
      {children}
      {dot && <span className="absolute right-1.5 top-1.5 size-2 rounded-full bg-coral" aria-hidden />}
    </button>
  )
}

// Subscribes to the levels (useLiveLevels): only this card renders on every tick, not the whole sidebar.
function RecordingCard({ live, onOpen, onStop }: { live: LiveMeeting; onOpen(): void; onStop(): void }): React.JSX.Element {
  const levels = useLiveLevels(live)
  const level = Math.max(levels.mic ?? 0, levels.system ?? 0)
  return (
    <div className="rounded-lg border border-sidebar-border bg-card p-3 shadow-soft">
      <div className="flex items-center gap-2">
        <span className={cn('size-2 shrink-0 rounded-full bg-coral', live.status === 'live' && 'pulse-dot')} aria-hidden />
        <span className="truncate text-[13px] font-semibold text-foreground">{live.title.trim() || t('Untitled meeting')}</span>
      </div>
      <div className="mt-2 flex items-center justify-between">
        {live.status === 'live' ? (
          <span className="font-display text-xl font-medium tabular-nums text-foreground">{formatClock(live.elapsedSec)}</span>
        ) : (
          <span className="flex items-center gap-2 text-[13px] text-muted-foreground">
            <Spinner className="size-3.5" />
            {live.status === 'starting' ? t('Starting...') : t('Finishing...')}
          </span>
        )}
        <WaveBars level={live.status === 'live' ? level : null} />
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <Button variant="outline" size="sm" onClick={onOpen}>
          <ArrowUpRight />
          {t('Open')}
        </Button>
        <Button size="sm" onClick={onStop} disabled={live.status !== 'live'}>
          <Square />
          {t('Stop')}
        </Button>
      </div>
    </div>
  )
}

// Without what the chosen AI needs (an account, a key, a model), notes cannot be generated: the
// Settings icon gets a warning.
function useAccountMissing(version: number): boolean {
  const [missing, setMissing] = useState(false)

  useEffect(() => {
    window.marola.getSettings().then(
      (settings) => setMissing(aiIncomplete(settings)),
      () => setMissing(true)
    )
  }, [version])

  return missing
}

function aiIncomplete({ ai, claudeConfigDir }: AppSettings): boolean {
  if (ai.provider === 'claude-code') return claudeConfigDir === null
  if (ai.provider === 'anthropic') return !ai.keys.anthropic
  if (ai.provider === 'openai') return !ai.models.openai || (!ai.keys.openai && !ai.openaiBaseUrl)
  return false
}

function settingsLabel(accountMissing: boolean): string {
  return accountMissing ? t('Settings (finish setting up the AI)') : t('Settings')
}
