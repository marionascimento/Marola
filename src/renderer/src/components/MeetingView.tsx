import {
  ArrowLeft,
  CalendarDays,
  Check,
  ChevronDown,
  Clock,
  Copy,
  FolderInput,
  Mic,
  MoreHorizontal,
  PanelRightClose,
  PanelRightOpen,
  Pencil,
  RefreshCw,
  Trash2
} from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { t, tc, tn } from '../../../shared/i18n'
import { speakerLabel } from '../../../shared/speakers'
import { findTemplate } from '../../../shared/templates'
import { transcriptText } from '../../../shared/transcript-text'
import type { MeetingChanges, MeetingDetail, Task } from '../../../shared/types'
import { errorMessage, formatDuration, formatLongDate, formatTime } from '../format'
import { useOpenPreference } from '../preferences'
import { PageBar, useShell } from '../shell'
import { Alert, Button, cn, EmptyState, Menu, MenuItem, Spinner } from '../ui'
import { useBatchDone } from './BatchDone'
import { ChatPanel } from './ChatPanel'
import { NotesEditor } from './NotesEditor'
import { NotesPanel } from './NotesPanel'
import { AvatarStack, firstNames, PersonAvatar, splitPeople } from './People'
import { FolderPicker } from './FolderPicker'
import { MyNotesField, type MyNotesHandle } from './MyNotesField'
import { RichText } from './RichText'
import { TemplatePicker } from './TemplatePicker'
import { Transcript } from './Transcript'

type Tab = 'summary' | 'notes' | 'transcript'

function tabs(): { id: Tab; label: string }[] {
  return [
    { id: 'summary', label: t('Summary') },
    { id: 'notes', label: t('My notes') },
    { id: 'transcript', label: t('Transcript') }
  ]
}

export function MeetingView({
  id,
  version,
  tasksVersion,
  generating,
  onGenerate,
  onDelete,
  canContinue,
  onContinue,
  onChanged,
  backLabel,
  onBack
}: {
  id: number
  // Changes when the notes were generated (again), to reload from the database.
  version: number
  // Changes when tasks change (here, on the tasks screen or through MCP).
  tasksVersion: number
  generating: boolean
  onGenerate(id: number): void
  onDelete(id: number): void
  // No meeting is being recorded: this one can be continued if it has ended.
  canContinue: boolean
  onContinue(id: number): void
  // The title or the notes changed: the sidebar list has to reload.
  onChanged(): void
  // "Home", or "Tasks" when the meeting was opened from there.
  backLabel: string
  onBack(): void
}): React.JSX.Element {
  const [meeting, setMeeting] = useState<MeetingDetail | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)
  const [saved, setSaved] = useState(0)
  const [copied, setCopied] = useState(false)
  const [transcriptCopied, setTranscriptCopied] = useState(false)
  const [tab, setTab] = useState<Tab>('summary')
  const [tasks, setTasks] = useState<Task[]>([])
  const [detailsOpen, toggleDetails] = useOpenPreference('marola:meeting-details')
  // The My notes field (only in an ended meeting), to save what is pending before editing.
  const myNotesField = useRef<MyNotesHandle>(null)
  const { templates, folders } = useShell()
  const batch = useBatchDone(
    (updated) => setTasks((list) => list.map((item) => updated.find((task) => task.id === item.id) ?? item)),
    setError
  )

  useEffect(() => {
    let current = true
    setError(null)
    window.marola.getMeeting(id).then(
      (detail) => current && setMeeting(detail),
      (loadError: unknown) => current && setError(errorMessage(loadError))
    )
    return () => {
      current = false
    }
  }, [id, version, saved])

  useEffect(() => {
    setEditing(false)
    setTab('summary')
    // The batch "Undo" belonged to the previous meeting.
    batch.clear()
  }, [id])

  // The action items of the notes as tasks, to be marked as done right here.
  useEffect(() => {
    let current = true
    window.marola.listTasks({ meetingId: id, status: 'all' }).then(
      (list) => current && setTasks(list),
      () => current && setTasks([])
    )
    return () => {
      current = false
    }
  }, [id, version, tasksVersion, saved])

  async function toggleTask(task: Task): Promise<void> {
    try {
      const updated = await window.marola.updateTask(task.id, { status: task.status === 'open' ? 'done' : 'open' })
      setTasks((list) => list.map((item) => (item.id === updated.id ? updated : item)))
    } catch (toggleError) {
      setError(errorMessage(toggleError))
    }
  }

  // The folder the summary suggested: move to it or dismiss.
  async function answerSuggestion(accept: boolean): Promise<void> {
    try {
      await window.marola.answerFolderSuggestion(id, accept)
      setMeeting((current) =>
        current
          ? {
              ...current,
              folderId: accept ? current.suggestedFolderId : current.folderId,
              suggestedFolderId: null
            }
          : current
      )
      onChanged()
    } catch (answerError) {
      setError(errorMessage(answerError))
    }
  }

  // "Edit": notes typed less than 800 ms ago go to the database (and to `meeting`) first, so the
  // editor opens with them and its "Save" does not write the older text over them.
  async function startEditing(): Promise<void> {
    if (myNotesField.current && !(await myNotesField.current.flush())) return
    setEditing(true)
  }

  async function save(changes: MeetingChanges): Promise<void> {
    await window.marola.updateMeeting(id, changes)
    // The My notes field is remounted (key with `saved`) before the meeting is read again, so it must
    // already hold the text saved by the editor, not the one from before editing.
    const { myNotes } = changes
    if (myNotes !== undefined) setMeeting((current) => (current ? { ...current, myNotes } : current))
    setEditing(false)
    setSaved((v) => v + 1)
    onChanged()
  }

  // Moves to another folder (or out of the folder).
  async function changeFolder(folderId: number | null): Promise<void> {
    try {
      await window.marola.updateMeeting(id, { folderId })
      setMeeting((current) => (current ? { ...current, folderId } : current))
      onChanged()
    } catch (changeError) {
      setError(errorMessage(changeError))
    }
  }

  // Changing the template regenerates the notes with the new organization.
  async function changeTemplate(template: string): Promise<void> {
    try {
      await window.marola.updateMeeting(id, { template })
      setMeeting((current) => (current ? { ...current, template } : current))
      onGenerate(id)
    } catch (changeError) {
      setError(errorMessage(changeError))
    }
  }

  async function copyMarkdown(): Promise<void> {
    try {
      await window.marola.copyMeetingMarkdown(id)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch (copyError) {
      setError(errorMessage(copyError))
    }
  }

  // The whole transcript, one "[mm:ss] Person: text" per line.
  async function copyTranscript(): Promise<void> {
    if (!meeting) return
    try {
      await navigator.clipboard.writeText(transcriptText(meeting.segments, meeting.speakerNames))
      setTranscriptCopied(true)
      setTimeout(() => setTranscriptCopied(false), 2000)
    } catch (copyError) {
      setError(errorMessage(copyError))
    }
  }

  const back = (
    <Button variant="ghost" size="sm" className="-ml-2" onClick={onBack}>
      <ArrowLeft />
      {backLabel}
    </Button>
  )

  if (!meeting || meeting.id !== id) {
    return (
      <div id="meeting-view" className="flex min-h-full flex-col">
        <PageBar>{back}</PageBar>
        <div className="px-4 pt-10 sm:px-6 md:px-12">
          {error ? (
            <Alert tone="danger">{error}</Alert>
          ) : (
            <p className="flex items-center gap-2 text-[14px] text-muted-foreground">
              <Spinner className="size-4" /> {t('Loading...')}
            </p>
          )}
        </div>
      </div>
    )
  }

  if (editing) {
    return (
      <div id="meeting-view" className="flex min-h-full flex-col">
        <NotesEditor meeting={meeting} onSave={save} onCancel={() => setEditing(false)} />
      </div>
    )
  }

  const title = meeting.notes?.title ?? meeting.title ?? t('Untitled meeting')
  const people = meetingPeople(meeting)
  const template = findTemplate(meeting.template, templates)
  const folder = folders.find((item) => item.id === meeting.folderId)
  const suggested = meeting.folderId === null ? folders.find((item) => item.id === meeting.suggestedFolderId) : undefined

  return (
    <div id="meeting-view" className="flex min-h-full flex-col">
      <PageBar
        actions={
          <>
            {/* The call dropped and the person came back: records again into this meeting, after what
                was already said. */}
            {canContinue && meeting.endedAt !== null && (
              <Button
                id="meeting-continue"
                variant="record"
                size="sm"
                onClick={() => onContinue(id)}
                aria-label={t('Continue')}
                title={t('Record again into this meeting, after what was already transcribed')}
              >
                <Mic />
                <span className="hidden sm:inline">{t('Continue')}</span>
              </Button>
            )}
            {meeting.notes && (
              <Button id="copy-markdown" variant="ghost" size="sm" onClick={() => void copyMarkdown()}>
                {copied ? <Check /> : <Copy />}
                <span className="hidden sm:inline">{copied ? t('Copied') : t('Copy')}</span>
              </Button>
            )}
            <Button variant="pill" size="sm" onClick={() => void startEditing()} disabled={generating} aria-label={t('Edit')}>
              <Pencil />
              <span className="hidden sm:inline">{t('Edit')}</span>
            </Button>
            <Menu label={t('More actions')} trigger={<MoreHorizontal />}>
              {(close) => (
                <>
                  {meeting.notes && (
                    <MenuItem
                      icon={<RefreshCw />}
                      disabled={generating}
                      onSelect={() => {
                        close()
                        onGenerate(id)
                      }}
                    >
                      {t('Generate the notes again')}
                    </MenuItem>
                  )}
                  <MenuItem
                    icon={<Copy />}
                    disabled={!meeting.notes}
                    onSelect={() => {
                      close()
                      void copyMarkdown()
                    }}
                  >
                    {t('Copy as Markdown')}
                  </MenuItem>
                  <div className="my-1 h-px bg-border" />
                  <MenuItem
                    icon={<Trash2 />}
                    destructive
                    disabled={generating}
                    onSelect={() => {
                      close()
                      onDelete(id)
                    }}
                  >
                    {t('Delete the meeting')}
                  </MenuItem>
                </>
              )}
            </Menu>
          </>
        }
      >
        {back}
      </PageBar>

      <div className="flex w-full flex-1 px-4 pt-8 sm:px-6 md:px-12 md:pt-10">
        <article className="min-w-0 flex-1 pb-10">
          <h1 id="notes-title" className="text-[26px] font-semibold leading-tight text-foreground md:text-[32px]">
            {title}
          </h1>
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[13px] text-muted-foreground [&_svg]:size-3.5">
            <span className="flex items-center gap-1.5">
              <CalendarDays /> {formatLongDate(meeting.startedAt)}, {formatTime(meeting.startedAt)}
            </span>
            <span className="flex items-center gap-1.5">
              <Clock /> {formatDuration(meeting.startedAt, meeting.endedAt)}
            </span>
            {people.length > 0 && (
              <span className={cn('flex min-w-0 items-center gap-2', detailsOpen && 'lg:hidden')}>
                <AvatarStack people={people} />
                <span className="truncate">{firstNames(people)}</span>
              </span>
            )}
          </div>

          {suggested && (
            <div
              id="folder-suggestion"
              className="mt-6 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-border bg-card px-4 py-3 text-[13.5px] text-muted-foreground"
            >
              <FolderInput className="size-4 shrink-0 text-subtle" aria-hidden />
              <span className="min-w-0 flex-1">
                <RichText
                  text={t('This meeting looks like it belongs in the folder {folder}.')}
                  values={{ folder: <strong className="font-semibold text-foreground">{suggested.name}</strong> }}
                />
              </span>
              <span className="flex items-center gap-1">
                <Button id="folder-suggestion-accept" size="sm" onClick={() => void answerSuggestion(true)}>
                  {t('Move to {folder}', { folder: suggested.name })}
                </Button>
                <Button id="folder-suggestion-dismiss" variant="ghost" size="sm" onClick={() => void answerSuggestion(false)}>
                  {t('Dismiss')}
                </Button>
              </span>
            </div>
          )}

          {error && (
            <div className="mt-6">
              <Alert tone="danger">{error}</Alert>
            </div>
          )}

          <div className="mt-8 flex flex-wrap items-end justify-between gap-x-3 gap-y-2 border-b border-border">
            <div role="tablist" aria-label={t('Meeting content')} className="scrollbar-none -mb-px flex gap-6 overflow-x-auto">
              {tabs().map((item) => (
                <button
                  key={item.id}
                  id={`tab-${item.id}`}
                  role="tab"
                  aria-selected={tab === item.id}
                  aria-controls={`panel-${item.id}`}
                  onClick={() => setTab(item.id)}
                  className={cn(
                    'h-10 shrink-0 border-b-2 text-[13.5px] font-semibold transition-colors',
                    tab === item.id
                      ? 'border-foreground text-foreground'
                      : 'border-transparent text-muted-foreground hover:text-foreground'
                  )}
                >
                  {item.label}
                  {item.id === 'transcript' && meeting.segments.length > 0 && (
                    <span className="ml-1.5 text-[11.5px] font-medium text-subtle">{meeting.segments.length}</span>
                  )}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-1.5 pb-2">
              <FolderPicker id="meeting-folder" value={meeting.folderId} onChange={(value) => void changeFolder(value)} />
              <TemplatePicker
                id="meeting-template"
                value={meeting.template}
                disabled={generating}
                onChange={(value) => void changeTemplate(value)}
              />
              {meeting.notes && (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={t('Generate the notes again')}
                  title={t('Generate the notes again')}
                  disabled={generating}
                  onClick={() => onGenerate(id)}
                >
                  <RefreshCw className={cn(generating && 'animate-spin')} />
                </Button>
              )}
            </div>
          </div>

          {/* The three tabs stay mounted: switching tabs keeps the scroll and redoes nothing. */}
          <TabPanel id="summary" active={tab}>
            <NotesPanel
              notes={meeting.notes}
              error={meeting.notesError}
              generating={generating}
              onGenerate={() => onGenerate(id)}
              tasks={tasks}
              onToggleTask={(task) => void toggleTask(task)}
              onCompleteTasks={batch.complete}
              batchNotice={batch.notice}
            />
          </TabPanel>
          <TabPanel id="notes" active={tab}>
            {/* Once the meeting has ended, notes can still be written here. While recording, they
                live on the recording screen, which saves them on stop. */}
            {meeting.endedAt !== null ? (
              <MyNotesField
                key={`${meeting.id}:${saved}`}
                ref={myNotesField}
                meetingId={meeting.id}
                value={meeting.myNotes}
                generating={generating}
                onSaved={(myNotes) => setMeeting((current) => (current?.id === meeting.id ? { ...current, myNotes } : current))}
                onRegenerate={meeting.notes && !generating ? () => onGenerate(id) : undefined}
              />
            ) : meeting.myNotes.trim() ? (
              <div
                id="my-notes"
                className="whitespace-pre-wrap rounded-xl border border-border bg-card p-5 text-[15px] leading-relaxed text-foreground shadow-soft"
              >
                {meeting.myNotes}
              </div>
            ) : (
              <EmptyState title={t('No notes for now')}>
                {t('While recording, write in "Your notes" on the recording screen.')}
              </EmptyState>
            )}
          </TabPanel>
          <TabPanel id="transcript" active={tab}>
            {meeting.segments.length > 0 ? (
              <>
                <div className="-mt-3 mb-5 flex justify-end">
                  <Button id="copy-transcript" variant="outline" size="sm" onClick={() => void copyTranscript()}>
                    {transcriptCopied ? <Check /> : <Copy />}
                    {transcriptCopied ? tc('transcript', 'Copied') : t('Copy transcript')}
                  </Button>
                </div>
                <Transcript segments={meeting.segments} speakerNames={meeting.speakerNames} />
              </>
            ) : (
              <EmptyState title={t('Nothing was transcribed')} />
            )}
          </TabPanel>
        </article>

        {/* The button sits on the inner edge of the panel, on the line of the first title, like the
            sidebar one, and slides with it: collapsed, only its column is left, and the fixed-width
            content is clipped to the right without reflowing. overflow-clip (not hidden) keeps the
            sticky position working. */}
        <aside
          aria-label={t('Meeting details')}
          className={cn(
            'hidden shrink-0 pl-4 transition-[width] duration-200 ease-out lg:block',
            detailsOpen ? 'w-[320px] xl:w-[340px]' : 'w-12'
          )}
        >
          <div className="sticky top-24 flex pb-10">
            <Button
              id="details-toggle"
              variant="ghost"
              size="icon-sm"
              className="-mt-2"
              onClick={toggleDetails}
              aria-label={detailsOpen ? t('Collapse the details') : t('Open the details')}
              aria-controls="meeting-details"
              aria-expanded={detailsOpen}
              title={detailsOpen ? t('Collapse the details') : t('Open the details')}
            >
              {detailsOpen ? <PanelRightClose /> : <PanelRightOpen />}
            </Button>
            <div
              id="meeting-details"
              inert={!detailsOpen}
              className={cn('min-w-0 flex-1 overflow-clip transition-opacity duration-200 ease-out', !detailsOpen && 'opacity-0')}
            >
              <div className="ml-2 w-[264px] space-y-6 xl:w-[284px]">
                {people.length > 0 && (
                  <DetailsSection id="participants" title={t('Participants')} count={people.length}>
                    <ul className="mt-3 space-y-2.5">
                      {people.map((name) => (
                        <li key={name} className="flex min-w-0 items-center gap-2.5 text-[13.5px] text-foreground">
                          <PersonAvatar name={name} size="md" />
                          <span className="truncate">{name}</span>
                        </li>
                      ))}
                    </ul>
                  </DetailsSection>
                )}
                <DetailsSection id="info" title={t('Details')} divider={people.length > 0}>
                  <dl className="mt-3 space-y-2.5 text-[13px]">
                    <Detail label={t('Date')}>{formatLongDate(meeting.startedAt)}</Detail>
                    <Detail label={t('Time')}>
                      {formatTime(meeting.startedAt)}
                      {meeting.endedAt !== null && ` – ${formatTime(meeting.endedAt)}`}
                    </Detail>
                    <Detail label={t('Duration')}>{formatDuration(meeting.startedAt, meeting.endedAt)}</Detail>
                    <Detail label={t('Folder')}>{folder?.name ?? t('No folder')}</Detail>
                    <Detail label={t('Template')}>{template.name}</Detail>
                    <Detail label={t('Segments')}>{meeting.segments.length}</Detail>
                  </dl>
                </DetailsSection>
                {meeting.notes && (
                  <DetailsSection id="next-steps" title={t('Next steps')} divider>
                    <p className="mt-2 font-display text-2xl font-medium text-foreground">
                      {meeting.notes.actionItems.length}
                      <span className="text-[13px] font-normal text-muted-foreground">
                        {' '}
                        {tn(meeting.notes.actionItems.length, 'task', 'tasks')}
                        {meeting.notes.decisions.length > 0 &&
                          ` · ${tn(meeting.notes.decisions.length, '{count} decision', '{count} decisions')}`}
                      </span>
                    </p>
                  </DetailsSection>
                )}
              </div>
            </div>
          </div>
        </aside>
      </div>

      <ChatPanel
        key={id}
        variant="dock"
        target={id}
        title={t('Questions about this meeting')}
        placeholder={t('Ask about this meeting')}
        suggestions={[
          t('Write a follow-up email'),
          t('What did I agree to do?'),
          t('Which points are still open?')
        ]}
      />
    </div>
  )
}

function TabPanel({ id, active, children }: { id: Tab; active: Tab; children: ReactNode }): React.JSX.Element {
  return (
    <div id={`panel-${id}`} role="tabpanel" aria-labelledby={`tab-${id}`} hidden={active !== id} className="mt-8">
      {children}
    </div>
  )
}

// Section of the details panel that opens and closes by its title (accordion). Each section remembers
// whether it was open, for all meetings.
function DetailsSection({
  id,
  title,
  count,
  divider = false,
  children
}: {
  id: string
  title: string
  count?: number
  divider?: boolean
  children: ReactNode
}): React.JSX.Element {
  const [open, toggle] = useOpenPreference(`marola:meeting-section:${id}`)
  return (
    <section className={cn(divider && 'border-t border-border pt-6')}>
      <button
        id={`details-${id}-toggle`}
        aria-expanded={open}
        aria-controls={`details-${id}`}
        onClick={toggle}
        className="group flex w-full items-center justify-between gap-2 text-left"
      >
        <span className="eyebrow transition-colors group-hover:text-foreground">
          {title}
          {count !== undefined && <span className="ml-1.5 tracking-normal text-subtle">{count}</span>}
        </span>
        <ChevronDown
          aria-hidden
          className={cn('size-3.5 text-subtle transition-transform duration-200', !open && '-rotate-90')}
        />
      </button>
      {/* The height animates from 0fr to 1fr in the grid; closed content stays out of the Tab order. */}
      <div
        id={`details-${id}`}
        inert={!open}
        className={cn('grid transition-[grid-template-rows] duration-200 ease-out', open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]')}
      >
        <div className="min-h-0 overflow-hidden">{children}</div>
      </div>
    </section>
  )
}

function Detail({ label, children }: { label: string; children: ReactNode }): React.JSX.Element {
  return (
    <div className="flex justify-between gap-3">
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd className="truncate text-right font-medium text-foreground">{children}</dd>
    </div>
  )
}

// Who took part: the names given (calendar or typed) or, without them, the participants separated by
// diarization.
function meetingPeople(meeting: MeetingDetail): string[] {
  const informed = splitPeople(meeting.participants)
  if (informed.length > 0) return informed
  const speakers = [...new Set(meeting.segments.map((segment) => segment.speaker).filter((s): s is string => !!s))]
  // In a continued meeting, the same person may have a number in each recording.
  return [...new Set(speakers.sort((a, b) => Number(a) - Number(b)).map((speaker) => speakerLabel(speaker, meeting.speakerNames)))]
}
