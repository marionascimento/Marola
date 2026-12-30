import { Info, TriangleAlert } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { eventParticipants } from '../../shared/calls'
import type { Folder, FolderInput } from '../../shared/folders'
import { t } from '../../shared/i18n'
import type { TemplateInfo } from '../../shared/templates'
import type { CalendarEvent, MeetingSummary, RecordRequest } from '../../shared/types'
import { AskView } from './components/AskView'
import { FolderDialog } from './components/FolderDialog'
import { FolderView } from './components/FolderView'
import { HomeView } from './components/HomeView'
import { LiveMeetingView } from './components/LiveMeetingView'
import { MeetingView } from './components/MeetingView'
import { SettingsView } from './components/SettingsView'
import { Sidebar, SidebarResizer, SidebarToggle, useSidebarSize } from './components/Sidebar'
import { TasksView } from './components/TasksView'
import { TemplatesDialog, TemplatesView } from './components/Templates'
import { useWelcome, WelcomeView } from './components/WelcomeView'
import { errorMessage } from './format'
import { useOpenPreference } from './preferences'
import { folderView, ShellContext, viewFolder, type View } from './shell'
import { Alert, ConfirmDialog, fillNodes } from './ui'
import { useLiveMeeting } from './use-live-meeting'

const SIDEBAR_KEY = 'marola:sidebar'
const WIDE = '(min-width: 768px)'
// How long a notice stays on screen before it goes away by itself.
const NOTICE_MS = 8000

export function App(): React.JSX.Element {
  const [welcome, closeWelcome] = useWelcome()
  const live = useLiveMeeting()
  const [view, setView] = useState<View>('home')
  const [query, setQuery] = useState('')
  const [meetings, setMeetings] = useState<MeetingSummary[]>([])
  const [results, setResults] = useState<MeetingSummary[] | null>(null)
  const [listVersion, setListVersion] = useState(0)
  const [detailVersion, setDetailVersion] = useState(0)
  const [settingsVersion, setSettingsVersion] = useState(0)
  const [tasksVersion, setTasksVersion] = useState(0)
  const [openTasks, setOpenTasks] = useState(0)
  // Meetings whose notes are being generated, with the number of runs for each: a meeting continued right
  // after it stopped asks for notes again before the first ones arrive.
  const [generating, setGenerating] = useState<ReadonlyMap<number, number>>(new Map())
  // Notice over the current view (a failed list or move, a meeting that was not saved). The `id` changes
  // with each notice, so the same text shown again restarts the timer.
  const [notice, setNotice] = useState<{ id: number; text: string; tone: 'info' | 'danger' } | null>(null)
  // The call changed while recording (src/shared/call-switch.ts): the request for the new call, which
  // starts after the view clears the previous meeting, and the notice in the recording view.
  const [nextCall, setNextCall] = useState<RecordRequest | null>(null)
  const [callNotice, setCallNotice] = useState<string | null>(null)
  const [askQuestion, setAskQuestion] = useState<{ id: number; text: string } | null>(null)
  // Open: the full sidebar; closed: the rail with icons only.
  const [sidebarOpen, toggleSidebarOpen, setSidebarOpen] = useOpenPreference(SIDEBAR_KEY, true)
  const sidebarCollapsed = !sidebarOpen
  const sidebarSize = useSidebarSize()
  const [drawerOpen, setDrawerOpen] = useState(false)
  // Meeting waiting for the delete confirmation.
  const [deleting, setDeleting] = useState<{ id: number; title: string } | null>(null)
  const [deleteBusy, setDeleteBusy] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const [templates, setTemplates] = useState<TemplateInfo[]>([])
  const [folders, setFolders] = useState<Folder[]>([])
  // Folder dialog: a new folder (whoever asked waits for the created one) or an edit.
  const [folderDialog, setFolderDialog] = useState<{ folder?: Folder; resolve?(folder: Folder | null): void } | null>(null)
  const [deletingFolder, setDeletingFolder] = useState<Folder | null>(null)
  // Template dialog opened from a template picker: applies the chosen one.
  const [templatesDialog, setTemplatesDialog] = useState<{ selected?: string; onApply(id: string): void } | null>(null)
  const [folderBusy, setFolderBusy] = useState(false)
  const [folderError, setFolderError] = useState<string | null>(null)
  const main = useRef<HTMLElement>(null)
  const search = useRef<HTMLInputElement>(null)
  // Meeting opened from the tasks view: the scroll position there, so that going back returns to the same
  // point of the list. Any other navigation forgets it.
  const [tasksScroll, setTasksScroll] = useState<number | null>(null)
  const restoreScroll = useRef<number | null>(null)

  // The notice goes away by itself after a while (and when closed, or when going to another view).
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(null), NOTICE_MS)
    return () => clearTimeout(timer)
  }, [notice])

  function notify(text: string, tone: 'info' | 'danger' = 'info'): void {
    setNotice((current) => ({ id: (current?.id ?? 0) + 1, text, tone }))
  }

  // Diarization finishes after the meeting stops: the transcript then gets its participants.
  useEffect(
    () =>
      window.marola.onMeetingUpdated(() => {
        setDetailVersion((v) => v + 1)
        setListVersion((v) => v + 1)
      }),
    []
  )

  // Tasks change here (notes, checking off, moving a meeting) and through the MCP server, which the window
  // picks up when it regains focus.
  useEffect(() => {
    const changed = (): void => setTasksVersion((v) => v + 1)
    const off = window.marola.onTasksUpdated(changed)
    window.addEventListener('focus', changed)
    return () => {
      off()
      window.removeEventListener('focus', changed)
    }
  }, [])

  useEffect(() => {
    let current = true
    window.marola.openTaskCount().then(
      (count) => current && setOpenTasks(count),
      () => undefined
    )
    return () => {
      current = false
    }
  }, [tasksVersion])

  // "Record" in the call alert (floating window) or in the menu bar icon. The functions change on every
  // render (they close over the current state); the listeners are registered once and call the latest
  // version.
  const handlers = useRef({ record, stopMeeting, switchMeeting, discardMeeting })
  useEffect(() => {
    handlers.current = { record, stopMeeting, switchMeeting, discardMeeting }
  })
  useEffect(() => {
    const offRecord = window.marola.onRecordRequest((request) => void handlers.current.record(request))
    const offStop = window.marola.onStopRequest(() => void handlers.current.stopMeeting())
    const offSwitch = window.marola.onSwitchRequest((request) => void handlers.current.switchMeeting(request))
    const offDiscard = window.marola.onDiscardRequest((id) => void handlers.current.discardMeeting(id))
    return () => {
      offRecord()
      offStop()
      offSwitch()
      offDiscard()
    }
  }, [])

  // The new call starts after the previous meeting is cleared from the view (title, notes, folder).
  useEffect(() => {
    if (!nextCall || live.status !== 'idle') return
    setNextCall(null)
    void live.start(nextCall)
  }, [nextCall, live.status])

  // The drawer is only for narrow windows: when the window widens, the sidebar is fixed again.
  useEffect(() => {
    const wide = window.matchMedia(WIDE)
    const onChange = (): void => {
      if (wide.matches) setDrawerOpen(false)
    }
    wide.addEventListener('change', onChange)
    return () => wide.removeEventListener('change', onChange)
  }, [])

  // Cmd+K goes to the search; Esc closes the drawer.
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        openSearch()
      } else if (event.key === 'Escape') {
        setDrawerOpen(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // All meetings (the home list and the recent ones in the sidebar) and the folders, with their counts.
  useEffect(() => {
    let current = true
    window.marola.listMeetings().then(
      (list) => current && setMeetings(list),
      (listError: unknown) => current && notify(errorMessage(listError), 'danger')
    )
    window.marola.listFolders().then(
      (list) => current && setFolders(list),
      () => undefined
    )
    return () => {
      current = false
    }
  }, [listVersion])

  // Summary templates: a change in the templates view reaches the whole app.
  useEffect(() => {
    window.marola.listTemplates().then(setTemplates, () => undefined)
    return window.marola.onTemplatesUpdated(setTemplates)
  }, [])

  // The search waits for a pause in typing.
  useEffect(() => {
    const text = query.trim()
    if (!text) {
      setResults(null)
      return
    }
    let current = true
    const timer = setTimeout(() => {
      window.marola.listMeetings(text).then(
        (list) => current && setResults(list),
        (listError: unknown) => current && notify(errorMessage(listError), 'danger')
      )
    }, 250)
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [query, listVersion])

  function navigate(next: View): void {
    // "Record" in a call alert during the preparation: goes to the meeting.
    if (welcome !== 'closed') closeWelcome()
    // The question from the home view is used once: going back to the ask view later does not repeat it.
    if (next !== 'ask') setAskQuestion(null)
    setView(next)
    setNotice(null)
    setDrawerOpen(false)
    setTasksScroll(null)
    main.current?.scrollTo({ top: 0 })
  }

  function openFromTasks(id: number): void {
    const scroll = main.current?.scrollTop ?? 0
    navigate(id)
    setTasksScroll(scroll)
  }

  function backToTasks(): void {
    restoreScroll.current = tasksScroll
    navigate('tasks')
  }

  // The tasks view comes back with the previous list already rendered, so it can scroll before painting.
  useLayoutEffect(() => {
    if (view !== 'tasks' || restoreScroll.current === null) return
    main.current?.scrollTo({ top: restoreScroll.current })
    restoreScroll.current = null
  }, [view])

  function toggleSidebar(): void {
    if (drawerOpen) setDrawerOpen(false)
    else toggleSidebarOpen()
  }

  // Opens the sidebar (or the drawer, in a narrow window) with the cursor in the search.
  function openSearch(): void {
    if (window.matchMedia(WIDE).matches) setSidebarOpen(true)
    else setDrawerOpen(true)
    requestAnimationFrame(() => search.current?.focus())
  }

  function changeQuery(text: string): void {
    setQuery(text)
    if (view !== 'home') navigate('home')
  }

  async function record(request: RecordRequest): Promise<void> {
    if (live.status !== 'idle') return
    navigate('live')
    await live.start(request)
  }

  function pickEvent(event: CalendarEvent): void {
    if (live.status !== 'idle') return
    live.prepare({ title: event.title, participants: eventParticipants(event), event })
    navigate('live')
  }

  function askAll(text: string): void {
    if (!text.trim()) return
    setAskQuestion({ id: Date.now(), text })
    navigate('ask')
  }

  async function stopMeeting(): Promise<void> {
    if (live.status !== 'live') return
    setNotice(null)
    setCallNotice(null)
    const stopped = await live.stop()
    setListVersion((v) => v + 1)
    if (stopped === null) {
      notify(t('No speech was transcribed, so the meeting was not saved.'))
      return
    }
    navigate(stopped.id)
    if (stopped.changed) void generateNotes(stopped.id)
  }

  // The call changed: the previous meeting stops and generates its notes, and the recording goes on in a
  // new one, without leaving the current view.
  async function switchMeeting(request: RecordRequest): Promise<void> {
    if (live.status !== 'live') return
    const previous = live.title.trim()
    const stopped = await live.stop()
    setListVersion((v) => v + 1)
    if (stopped === null) live.reset()
    else if (stopped.changed) void generateNotes(stopped.id)
    setCallNotice(
      stopped && previous
        ? t('The call changed: "{title}" was saved and the recording continues in a new meeting.', { title: previous })
        : t('The call changed: the recording continues in a new meeting.')
    )
    setNextCall(request)
  }

  // "Do not record" in the call switch alert: the meeting of the new call is deleted, without notes.
  async function discardMeeting(id: number): Promise<void> {
    if (live.status !== 'live' || live.meetingId !== id) return
    const stopped = await live.stop()
    setCallNotice(null)
    try {
      if (stopped) await window.marola.deleteMeeting(stopped.id)
      notify(t('The new call was not recorded.'))
    } catch (deleteError) {
      notify(errorMessage(deleteError), 'danger')
    }
    setListVersion((v) => v + 1)
  }

  // "Continue" on a finished meeting (the call dropped and was resumed): records into it again.
  async function continueMeeting(id: number): Promise<void> {
    if (live.status !== 'idle') return
    navigate('live')
    await live.resume(id)
    // The meeting shows as recording in the sidebar again.
    setListVersion((v) => v + 1)
  }

  async function generateNotes(id: number): Promise<void> {
    setGenerating((runs) => new Map(runs).set(id, (runs.get(id) ?? 0) + 1))
    try {
      await window.marola.generateNotes(id)
    } catch {
      // The error is saved with the meeting and shown in the notes panel.
    } finally {
      setGenerating((runs) => {
        const next = new Map(runs)
        const left = (runs.get(id) ?? 1) - 1
        if (left > 0) next.set(id, left)
        else next.delete(id)
        return next
      })
      setListVersion((v) => v + 1)
      setDetailVersion((v) => v + 1)
    }
  }

  // Opens the new folder dialog; whoever asked (a folder picker) gets the created folder.
  function createFolder(): Promise<Folder | null> {
    return new Promise((resolve) => {
      setFolderError(null)
      setFolderDialog({ resolve })
    })
  }

  function closeFolderDialog(): void {
    folderDialog?.resolve?.(null)
    setFolderDialog(null)
  }

  async function saveFolder(input: FolderInput): Promise<void> {
    const editing = folderDialog?.folder
    if (editing) {
      await window.marola.updateFolder(editing.id, input)
      folderDialog?.resolve?.(null)
    } else {
      const created = await window.marola.createFolder(input)
      if (folderDialog?.resolve) folderDialog.resolve(created)
      else navigate(folderView(created.id))
    }
    setFolderDialog(null)
    setListVersion((v) => v + 1)
  }

  // Meeting dragged onto a folder in the sidebar.
  async function moveMeeting(meetingId: number, folderId: number): Promise<void> {
    try {
      await window.marola.updateMeeting(meetingId, { folderId })
      setListVersion((v) => v + 1)
      setDetailVersion((v) => v + 1)
    } catch (moveError) {
      notify(errorMessage(moveError), 'danger')
    }
  }

  async function confirmDeleteFolder(): Promise<void> {
    if (!deletingFolder) return
    setFolderBusy(true)
    try {
      await window.marola.deleteFolder(deletingFolder.id)
      if (viewFolder(view) === deletingFolder.id) navigate('home')
      if (live.folderId === deletingFolder.id) live.setFolderId(null)
      setDeletingFolder(null)
      setListVersion((v) => v + 1)
      setDetailVersion((v) => v + 1)
    } catch (error) {
      setFolderError(errorMessage(error))
    } finally {
      setFolderBusy(false)
    }
  }

  // New meeting, already in the open folder.
  function newMeetingIn(folderId: number): void {
    if (live.status === 'idle') live.setFolderId(folderId)
    navigate('live')
  }

  // The meeting being recorded and one whose notes are being generated cannot be deleted.
  function canDelete(meeting: { id: number; endedAt: number | null }): boolean {
    return meeting.endedAt !== null && !generating.has(meeting.id)
  }

  function askDelete(id: number, title: string | null): void {
    setDeleteError(null)
    setDeleting({ id, title: title ?? t('Untitled meeting') })
  }

  async function confirmDelete(): Promise<void> {
    if (!deleting) return
    setDeleteBusy(true)
    try {
      await window.marola.deleteMeeting(deleting.id)
      if (view === deleting.id) navigate('home')
      setListVersion((v) => v + 1)
      setDeleting(null)
    } catch (error) {
      setDeleteError(errorMessage(error))
    } finally {
      setDeleteBusy(false)
    }
  }

  if (welcome === 'checking') return <div className="h-screen bg-background" />
  if (welcome === 'open') return <WelcomeView onClose={closeWelcome} />
  return (
    <ShellContext.Provider
      value={{
        view,
        openDrawer: () => setDrawerOpen(true),
        sidebarCollapsed,
        navigate,
        recording: { status: live.status, elapsedSec: live.elapsedSec },
        templates,
        folders,
        createFolder,
        openTemplates: setTemplatesDialog
      }}
    >
      <div className="flex h-screen overflow-hidden bg-background">
        <Sidebar
          view={view}
          onNavigate={(next) => {
            if (next === 'home') setQuery('')
            navigate(next)
          }}
          live={live}
          onStop={() => void stopMeeting()}
          recent={meetings}
          query={query}
          onQuery={changeQuery}
          searchRef={search}
          collapsed={sidebarCollapsed}
          width={sidebarSize.width}
          resizing={sidebarSize.resizing}
          drawer={drawerOpen}
          onCloseDrawer={() => setDrawerOpen(false)}
          onSearch={openSearch}
          onDelete={(meeting) => askDelete(meeting.id, meeting.title)}
          canDelete={canDelete}
          onNewFolder={() => {
            setFolderError(null)
            setFolderDialog({})
          }}
          onEditFolder={(folder) => {
            setFolderError(null)
            setFolderDialog({ folder })
          }}
          onMoveMeeting={(meetingId, folderId) => void moveMeeting(meetingId, folderId)}
          settingsVersion={settingsVersion}
          openTasks={openTasks}
        />
        <main ref={main} className="relative flex min-w-0 flex-1 flex-col overflow-y-auto">
          {/* Over the view, right below the top bar, and fixed while scrolling. The strip has no height, so the
              notice does not push the view down. */}
          {notice && (
            <div className="pointer-events-none sticky top-16 z-40 h-0 px-4 sm:px-6">
              <div className="pointer-events-auto mx-auto max-w-xl">
                <Alert
                  key={notice.id}
                  id="app-notice"
                  tone={notice.tone}
                  icon={notice.tone === 'danger' ? <TriangleAlert /> : <Info />}
                  className="animate-fade-up shadow-float"
                  onClose={() => setNotice(null)}
                >
                  {notice.text}
                </Alert>
              </div>
            </div>
          )}
          {view === 'home' ? (
            <HomeView
              meetings={results ?? meetings}
              query={query}
              onQuery={setQuery}
              onOpen={navigate}
              onNewMeeting={() => navigate('live')}
              onRecordEvent={(event) => void record({ title: event.title, participants: eventParticipants(event), event })}
              onPrepareEvent={pickEvent}
              recording={live.status !== 'idle'}
              onAsk={askAll}
              onDelete={(meeting) => askDelete(meeting.id, meeting.title)}
              canDelete={canDelete}
            />
          ) : view === 'live' ? (
            <LiveMeetingView live={live} onStop={() => void stopMeeting()} callNotice={callNotice} />
          ) : view === 'ask' ? (
            <AskView initialQuestion={askQuestion} />
          ) : view === 'tasks' ? (
            <TasksView version={tasksVersion} onOpenMeeting={openFromTasks} />
          ) : view === 'templates' ? (
            <TemplatesView />
          ) : view === 'settings' ? (
            <SettingsView onAccountChange={() => setSettingsVersion((v) => v + 1)} />
          ) : typeof view === 'string' ? (
            <OpenFolder
              folder={folders.find((folder) => folder.id === viewFolder(view))}
              render={(folder) => (
                <FolderView
                  key={folder.id}
                  folder={folder}
                  version={listVersion}
                  onOpen={navigate}
                  onNewMeeting={() => newMeetingIn(folder.id)}
                  onEdit={() => {
                    setFolderError(null)
                    setFolderDialog({ folder })
                  }}
                  onDeleteFolder={() => {
                    setFolderError(null)
                    setDeletingFolder(folder)
                  }}
                  onDeleteMeeting={(meeting) => askDelete(meeting.id, meeting.title)}
                  canDelete={canDelete}
                  recording={live.status !== 'idle'}
                />
              )}
            />
          ) : (
            <MeetingView
              id={view}
              version={detailVersion}
              tasksVersion={tasksVersion}
              generating={generating.has(view)}
              onGenerate={(id) => void generateNotes(id)}
              onDelete={(id) => askDelete(id, meetings.find((meeting) => meeting.id === id)?.title ?? null)}
              canContinue={live.status === 'idle'}
              onContinue={(id) => void continueMeeting(id)}
              onChanged={() => setListVersion((v) => v + 1)}
              backLabel={tasksScroll !== null ? t('Tasks') : t('Home')}
              onBack={tasksScroll !== null ? backToTasks : () => navigate('home')}
            />
          )}
        </main>
        <SidebarToggle
          collapsed={sidebarCollapsed}
          width={sidebarSize.width}
          resizing={sidebarSize.resizing}
          onToggle={toggleSidebar}
        />
        {!sidebarCollapsed && <SidebarResizer size={sidebarSize} />}
        {/* After the page, so the top bar does not drag the window from under the backdrop. */}
        {drawerOpen && (
          <div
            className="animate-fade-in fixed inset-0 z-40 bg-black/30 [-webkit-app-region:no-drag] md:hidden"
            aria-hidden
            onClick={() => setDrawerOpen(false)}
          />
        )}
        {deleting && (
          <ConfirmDialog
            title={t('Delete this meeting?')}
            description={fillNodes(
              t('{title} will be removed from Marola with its transcript, notes, your own notes and questions. This cannot be undone.'),
              { title: <span className="font-medium text-foreground">{deleting.title}</span> }
            )}
            confirmLabel={t('Delete')}
            busy={deleteBusy}
            error={deleteError}
            onConfirm={() => void confirmDelete()}
            onCancel={() => setDeleting(null)}
          />
        )}
        {folderDialog && (
          <FolderDialog
            folder={folderDialog.folder}
            onSave={saveFolder}
            onClose={closeFolderDialog}
            onDelete={
              folderDialog.folder
                ? () => {
                    setDeletingFolder(folderDialog.folder!)
                    setFolderDialog(null)
                  }
                : undefined
            }
          />
        )}
        {templatesDialog && (
          <TemplatesDialog
            initial={templatesDialog.selected}
            onApply={templatesDialog.onApply}
            onClose={() => setTemplatesDialog(null)}
          />
        )}
        {deletingFolder && (
          <ConfirmDialog
            title={t('Delete this folder?')}
            description={fillNodes(
              t('{name} will be removed from the sidebar, along with its conversation. Its meetings are not deleted: they stay in Home, without a folder.'),
              { name: <span className="font-medium text-foreground">{deletingFolder.name}</span> }
            )}
            confirmLabel={t('Delete folder')}
            busy={folderBusy}
            error={folderError}
            onConfirm={() => void confirmDeleteFolder()}
            onCancel={() => setDeletingFolder(null)}
          />
        )}
      </div>
    </ShellContext.Provider>
  )
}

// Open folder: nothing while the list loads (or when the folder has just been deleted).
function OpenFolder({
  folder,
  render
}: {
  folder: Folder | undefined
  render(folder: Folder): React.JSX.Element
}): React.JSX.Element | null {
  return folder ? render(folder) : null
}
