import { CalendarClock, CalendarPlus, Check, FileText, Folder, Inbox, MoreHorizontal, Plus, Trash2, Undo2, UserRound } from 'lucide-react'
import { useEffect, useState } from 'react'
import { getLocale, t, tc, tn } from '../../../shared/i18n'
import {
  dueBucket,
  dueLabel,
  groupTasks,
  localDate,
  taskKinds,
  taskPeople,
  type TaskGroup,
  type TaskPerson
} from '../../../shared/tasks'
import type { Task, TaskChanges, TaskKind } from '../../../shared/types'
import { errorMessage } from '../format'
import { PageBar, useShell } from '../shell'
import { Alert, Button, buttonClass, cn, EmptyState, inputClass, Menu, MenuItem, Select, Switch } from '../ui'
import { BatchDoneButton, useBatchDone } from './BatchDone'
import { DuePicker } from './DuePicker'
import { FolderIcon } from './FolderIcon'

// Reloads on its own: Claude Code can change tasks through the MCP server while the app is open.
const REFRESH_MS = 5_000

// Folder in the filter: all of them, one of them, or tasks with no folder.
type FolderFilter = 'all' | 'none' | number

// How the screen was left: coming back from a meeting opened here, the list shows up at once (and App
// restores the scroll), on the same tab and with the same filters.
let last: { tasks: Task[] | null; kind: TaskKind; showClosed: boolean; folder: FolderFilter; person: string | null } = {
  tasks: null,
  kind: 'mine',
  showClosed: false,
  folder: 'all',
  person: null
}

function emptyText(kind: TaskKind): { title: string; text: string } {
  switch (kind) {
    case 'mine':
      return { title: t('You have no open tasks'), text: t('Tasks assigned to you in meetings show up here.') }
    case 'follow':
      return { title: t('Nothing to follow up on'), text: t('Tasks assigned to other people show up here.') }
    case 'triage':
      return { title: t('Nothing to sort'), text: t('Tasks with no clear owner in the meeting wait here for you to say whose they are.') }
  }
}

// Tasks from meetings: mine, waiting on others and to sort, by folder and by due date.
export function TasksView({
  version,
  onOpenMeeting
}: {
  // Changes when tasks change inside the app (notes generated, meeting moved), to reload.
  version: number
  onOpenMeeting(id: number): void
}): React.JSX.Element {
  const { folders } = useShell()
  const [tasks, setTasks] = useState<Task[] | null>(last.tasks)
  const [kind, setKind] = useState<TaskKind>(last.kind)
  const [showClosed, setShowClosed] = useState(last.showClosed)
  const [folderChoice, setFolderChoice] = useState<FolderFilter>(last.folder)
  const [personChoice, setPersonChoice] = useState<string | null>(last.person)
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [reload, setReload] = useState(0)
  const batch = useBatchDone(
    (updated) => setTasks((list) => list?.map((item) => updated.find((task) => task.id === item.id) ?? item) ?? null),
    setError
  )

  useEffect(() => {
    last = { tasks, kind, showClosed, folder: folderChoice, person: personChoice }
  }, [tasks, kind, showClosed, folderChoice, personChoice])

  useEffect(() => {
    let current = true
    window.marola.listTasks({ status: 'all' }).then(
      (list) => current && setTasks(list),
      (loadError: unknown) => current && setError(errorMessage(loadError))
    )
    return () => {
      current = false
    }
  }, [version, reload])

  // Changes made through MCP in Claude Code send no event, so the list is read again from time to
  // time (window focus already arrives through `version`, from App).
  useEffect(() => {
    const timer = setInterval(() => setReload((value) => value + 1), REFRESH_MS)
    return () => clearInterval(timer)
  }, [])

  async function change(task: Task, changes: TaskChanges): Promise<void> {
    setError(null)
    try {
      const updated = await window.marola.updateTask(task.id, changes)
      setTasks((list) => list?.map((item) => (item.id === updated.id ? updated : item)) ?? null)
    } catch (changeError) {
      setError(errorMessage(changeError))
    }
  }

  const now = Date.now()
  const all = tasks ?? []
  const people = taskPeople(all)

  // Folder and person filters, shared by the three tabs. A folder that has no tasks left, or a person
  // with no tasks in the chosen folder, stops filtering.
  const folderChoices = folders.filter((item) => all.some((task) => task.folderId === item.id))
  const hasNoFolder = all.some((task) => task.folderId === null)
  const folder =
    folderChoice === 'all' || (folderChoice === 'none' ? hasNoFolder : folderChoices.some((item) => item.id === folderChoice))
      ? folderChoice
      : 'all'
  const inFolder = (task: Task): boolean => folder === 'all' || (task.folderId ?? 'none') === folder
  const withPerson = (task: Task, key: string): boolean => people.get(task.id)?.some((item) => item.key === key) ?? false
  const personChoices = new Map<string, TaskPerson & { open: number }>()
  for (const task of all) {
    if (!inFolder(task) || (!showClosed && task.status !== 'open')) continue
    for (const item of people.get(task.id) ?? []) {
      const choice = personChoices.get(item.key) ?? { ...item, open: 0 }
      if (task.status === 'open') choice.open += 1
      personChoices.set(item.key, choice)
    }
  }
  const person = personChoice !== null && personChoices.has(personChoice) ? personChoice : null
  const filtered = folder !== 'all' || person !== null
  const matches = (task: Task): boolean => inFolder(task) && (person === null || withPerson(task, person))

  const open = all.filter((task) => task.status === 'open' && matches(task))
  const visible = all.filter((task) => task.kind === kind && matches(task) && (showClosed || task.status === 'open'))
  const groups = groupTasks(visible, folders, now)
  const visibleOpen = visible.filter((task) => task.status === 'open')

  // Choosing someone switches to the tab where they have tasks, if the current one has none.
  function choosePerson(key: string | null): void {
    setPersonChoice(key)
    if (key === null) return
    const count = (tab: TaskKind): number =>
      all.filter((task) => task.kind === tab && task.status === 'open' && inFolder(task) && withPerson(task, key)).length
    if (count(kind) > 0) return
    const best = taskKinds().map((tab) => tab.id).sort((a, b) => count(b) - count(a))[0]
    if (count(best) > 0) setKind(best)
  }

  return (
    <div id="tasks-view" className="flex min-h-full flex-col">
      <PageBar
        actions={
          <Button id="task-new" variant="outline" size="sm" onClick={() => setCreating(true)}>
            <Plus />
            <span className="hidden sm:inline">{t('New task')}</span>
          </Button>
        }
      >
        <span className="text-[14px] font-semibold text-foreground">{t('Tasks')}</span>
      </PageBar>

      <div className="w-full flex-1 px-4 pb-10 pt-8 sm:px-6 md:px-12 md:pt-10">
        <h1 className="text-[26px] font-semibold leading-tight text-foreground md:text-[32px]">{t('Tasks')}</h1>
        <p className="mt-1 max-w-2xl text-[14px] text-muted-foreground">
          {t('What was assigned to you in meetings and what you need to follow up on, by folder and by due date.')}
        </p>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
          <div role="tablist" aria-label={t('Task lists')} className="inline-flex rounded-lg bg-muted p-1">
            {taskKinds().map((tab) => {
              const count = open.filter((task) => task.kind === tab.id).length
              return (
                <button
                  key={tab.id}
                  id={`tasks-tab-${tab.id}`}
                  role="tab"
                  aria-selected={kind === tab.id}
                  onClick={() => setKind(tab.id)}
                  className={cn(
                    'inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-[13px] font-medium transition-colors',
                    kind === tab.id ? 'bg-card text-foreground shadow-soft' : 'text-muted-foreground hover:text-foreground'
                  )}
                >
                  {tab.label}
                  <span className="tabular-nums text-subtle">{count}</span>
                </button>
              )
            })}
          </div>
          <Switch id="tasks-show-closed" checked={showClosed} onChange={setShowClosed} label={t('Show done')} />
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Select
            id="tasks-folder"
            aria-label={t('Folder')}
            icon={<Folder />}
            className="max-w-56"
            value={String(folder)}
            onChange={(event) => {
              const value = event.target.value
              setFolderChoice(value === 'all' || value === 'none' ? value : Number(value))
            }}
          >
            <option value="all">{t('All folders')}</option>
            {folderChoices.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
            {hasNoFolder && <option value="none">{t('No folder')}</option>}
          </Select>
          <Select
            id="tasks-person"
            aria-label={t('Person')}
            icon={<UserRound />}
            className="max-w-56"
            value={person ?? ''}
            onChange={(event) => choosePerson(event.target.value || null)}
          >
            <option value="">{t('All people')}</option>
            {[...personChoices.values()]
              .sort((a, b) => a.name.localeCompare(b.name, getLocale()))
              .map((choice) => (
                <option key={choice.key} value={choice.key}>
                  {choice.name} ({choice.open})
                </option>
              ))}
          </Select>
          {filtered && (
            <Button
              id="tasks-clear-filters"
              variant="ghost"
              size="sm"
              onClick={() => {
                setFolderChoice('all')
                setPersonChoice(null)
              }}
            >
              {t('Clear')}
            </Button>
          )}
          {/* Batch complete: the open tasks of this tab, with the filters. */}
          {visibleOpen.length > 0 && (
            <div className="ml-auto">
              <BatchDoneButton
                id="tasks-done-all"
                label={t('Complete all')}
                count={visibleOpen.length}
                title={
                  filtered
                    ? tn(
                        visibleOpen.length,
                        'Mark the open task in this filtered list as done',
                        'Mark the {count} open tasks in this filtered list as done'
                      )
                    : tn(
                        visibleOpen.length,
                        'Mark the open task in this list as done',
                        'Mark the {count} open tasks in this list as done'
                      )
                }
                onClick={() => batch.complete(visibleOpen)}
              />
            </div>
          )}
        </div>

        {batch.notice && <div className="mt-4">{batch.notice}</div>}

        {error && (
          <div className="mt-6">
            <Alert tone="danger">{error}</Alert>
          </div>
        )}

        {creating && (
          <NewTaskForm
            kind={kind}
            onCancel={() => setCreating(false)}
            onCreated={(task) => {
              setCreating(false)
              setKind(task.kind)
              setTasks((list) => [...(list ?? []), task])
            }}
          />
        )}

        <div id="tasks-list" className="mt-8 space-y-10">
          {tasks !== null &&
            groups.length === 0 &&
            (filtered ? (
              <EmptyState title={t('Nothing in this tab with these filters')}>{t('Check the other tabs or clear the filters.')}</EmptyState>
            ) : (
              <EmptyState title={emptyText(kind).title}>{emptyText(kind).text}</EmptyState>
            ))}
          {groups.map((group) => (
            <FolderGroup
              key={group.folderId ?? 'none'}
              group={group}
              kind={kind}
              now={now}
              people={people}
              onChange={(task, changes) => void change(task, changes)}
              // With a single folder, the "Complete all" button above already covers it.
              onCompleteAll={groups.length > 1 ? batch.complete : undefined}
              onOpenMeeting={onOpenMeeting}
              onPerson={(key) => {
                choosePerson(key)
                document.getElementById('tasks-view')?.scrollIntoView({ block: 'start' })
              }}
            />
          ))}
        </div>
      </div>
    </div>
  )
}

function FolderGroup({
  group,
  kind,
  now,
  people,
  onChange,
  onCompleteAll,
  onOpenMeeting,
  onPerson
}: {
  group: TaskGroup
  kind: TaskKind
  now: number
  people: Map<number, TaskPerson[]>
  onChange(task: Task, changes: TaskChanges): void
  onCompleteAll?(tasks: Task[]): void
  onOpenMeeting(id: number): void
  onPerson(key: string): void
}): React.JSX.Element {
  const folder = useShell().folders.find((item) => item.id === group.folderId)
  return (
    <section data-folder={group.folderId ?? 'none'}>
      <h2 className="flex items-center gap-2 text-[15px] font-semibold text-foreground">
        {folder ? (
          <FolderIcon icon={folder.icon} color={folder.color} className="size-4" />
        ) : (
          <Inbox className="size-4 text-subtle" />
        )}
        {group.name}
        <span className="text-[13px] font-normal text-subtle">· {tn(group.open, '{count} open task', '{count} open tasks')}</span>
        {onCompleteAll && group.open > 0 && (
          <span className="ml-auto font-normal">
            <BatchDoneButton
              label={t('Complete')}
              title={tn(
                group.open,
                'Mark the open task in {folder} as done',
                'Mark the {count} open tasks in {folder} as done',
                { folder: group.name }
              )}
              onClick={() => onCompleteAll(group.buckets.flatMap((bucket) => bucket.tasks))}
            />
          </span>
        )}
      </h2>
      {group.buckets.map((bucket) => (
        <div key={bucket.bucket} data-bucket={bucket.bucket} className="mt-4">
          <p className={cn('eyebrow pb-1', bucket.bucket === 'overdue' && 'text-destructive')}>{bucket.label}</p>
          <ul className="divide-y divide-border rounded-xl border border-border bg-card">
            {bucket.tasks.map((task) => (
              <TaskItem
                key={task.id}
                task={task}
                kind={kind}
                now={now}
                people={people.get(task.id) ?? []}
                onChange={(changes) => onChange(task, changes)}
                onOpenMeeting={onOpenMeeting}
                onPerson={onPerson}
              />
            ))}
          </ul>
        </div>
      ))}
    </section>
  )
}

function TaskItem({
  task,
  kind,
  now,
  people,
  onChange,
  onOpenMeeting,
  onPerson
}: {
  task: Task
  kind: TaskKind
  now: number
  people: TaskPerson[]
  onChange(changes: TaskChanges): void
  onOpenMeeting(id: number): void
  onPerson(key: string): void
}): React.JSX.Element {
  const [pickingDue, setPickingDue] = useState(false)
  const closed = task.status !== 'open'
  const overdue = dueBucket(task, now) === 'overdue'
  const hasDue = Boolean(task.dueDate || task.dueText)
  const due = t('due: {date}', { date: task.dueDate ? dueLabel(task.dueDate, now) : (task.dueText ?? '') })
  const said = task.dueDate ? task.dueText : null
  return (
    <li data-task={task.id} className="group flex items-start gap-3 px-4 py-3">
      <button
        type="button"
        role="checkbox"
        aria-checked={closed}
        aria-label={closed ? t('Reopen the task') : t('Mark as done')}
        title={closed ? t('Reopen') : t('Mark as done')}
        onClick={() => onChange({ status: closed ? 'open' : 'done' })}
        className={cn(
          'task-check mt-0.5 inline-flex size-[18px] shrink-0 items-center justify-center rounded-full border transition-colors',
          closed ? 'border-primary bg-primary text-primary-foreground' : 'border-input hover:border-foreground'
        )}
      >
        {closed && <Check className="size-3" strokeWidth={3} />}
      </button>
      <div className="min-w-0 flex-1">
        <p className={cn('text-[14px] leading-snug text-foreground', closed && 'text-subtle line-through')}>
          {task.text}
          {task.status === 'dropped' && <span className="ml-2 text-[12px] no-underline">({t('discarded')})</span>}
        </p>
        <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12.5px] text-muted-foreground">
          {/* Each name filters the tasks of that person, to follow up on everything at once. */}
          {people.length > 0 && kind !== 'mine' && (
            <span className="inline-flex items-center gap-1 font-medium text-foreground">
              <UserRound className="size-3" />
              <span>
                {/* The parts alternate name, separator, name ("Ana, Bruno and Carla"). */}
                {new Intl.ListFormat(getLocale(), { type: 'conjunction' })
                  .formatToParts(people.map((item) => item.name))
                  .map((part, index) => {
                    if (part.type === 'literal') {
                      return (
                        <span key={index} className="font-normal text-muted-foreground">
                          {part.value}
                        </span>
                      )
                    }
                    const item = people[index / 2]
                    return (
                      <button
                        key={index}
                        type="button"
                        className="task-owner hover:underline"
                        title={t('Show only tasks for {name}', { name: item.name })}
                        onClick={() => onPerson(item.key)}
                      >
                        {item.name}
                      </button>
                    )
                  })}
              </span>
            </span>
          )}
          {task.meetingId !== null && (
            <button
              type="button"
              className="truncate hover:text-foreground hover:underline"
              onClick={() => onOpenMeeting(task.meetingId!)}
            >
              {task.meetingTitle ?? t('Untitled meeting')}
              {/* The day, with the year when it is not the current one (like the due date). */}
              {task.meetingStartedAt !== null && ` · ${dueLabel(localDate(task.meetingStartedAt), now)}`}
            </button>
          )}
          {hasDue &&
            (closed ? (
              <span className="inline-flex items-center gap-1" title={said ? t('Said in the meeting: {text}', { text: said }) : undefined}>
                <CalendarClock className="size-3" />
                {due}
              </span>
            ) : (
              // The chip is the calendar button itself: one click opens it, another on a day saves.
              <DuePicker
                value={task.dueDate}
                now={now}
                open={pickingDue}
                onOpenChange={setPickingDue}
                onPick={(dueDate) => onChange({ dueDate })}
                title={
                  !task.dueDate
                    ? t('Set a due date')
                    : said
                      ? t('Change the due date (said in the meeting: {text})', { text: said.toLowerCase() })
                      : t('Change the due date')
                }
                className={cn(
                  'task-due -mx-1 inline-flex items-center gap-1 rounded px-1 transition-colors',
                  overdue ? 'font-medium text-destructive hover:bg-destructive/8' : 'hover:bg-accent hover:text-foreground'
                )}
              >
                <CalendarClock className="size-3" />
                {due}
              </DuePicker>
            ))}
        </p>
      </div>
      <div className="flex shrink-0 items-center">
        {/* With no due date, the calendar is an icon that shows up when hovering the task. */}
        {!closed && !hasDue && kind !== 'triage' && (
          <DuePicker
            value={null}
            now={now}
            open={pickingDue}
            onOpenChange={setPickingDue}
            onPick={(dueDate) => onChange({ dueDate })}
            title={t('Set a due date')}
            className={buttonClass(
              'ghost',
              'icon-sm',
              cn('task-due', pickingDue ? 'opacity-100' : 'opacity-0 focus-visible:opacity-100 group-hover:opacity-100')
            )}
          >
            <CalendarPlus />
            <span className="sr-only">{t('Set a due date')}</span>
          </DuePicker>
        )}
        {task.meetingId !== null && (
          <Button
            variant="ghost"
            size="icon-sm"
            className="task-meeting"
            aria-label={t('Open the meeting')}
            title={task.meetingTitle ? t('Open the meeting: {title}', { title: task.meetingTitle }) : t('Open the meeting')}
            onClick={() => onOpenMeeting(task.meetingId!)}
          >
            <FileText />
          </Button>
        )}
        {kind === 'triage' && !closed ? (
          <div className="ml-1 flex items-center gap-1">
            <Button variant="outline" size="sm" className="task-mine" onClick={() => onChange({ kind: 'mine' })}>
              {t("It's mine")}
            </Button>
            <Button variant="outline" size="sm" className="task-follow" onClick={() => onChange({ kind: 'follow' })}>
              {t('Waiting on')}
            </Button>
            <Button variant="ghost" size="sm" className="task-drop" onClick={() => onChange({ status: 'dropped' })}>
              {t('Discard')}
            </Button>
          </div>
        ) : (
          <Menu label={t('Task actions')} trigger={<MoreHorizontal />}>
            {(close) => (
              <>
                {closed ? (
                  <MenuItem
                    icon={<Undo2 />}
                    onSelect={() => {
                      close()
                      onChange({ status: 'open' })
                    }}
                  >
                    {t('Reopen')}
                  </MenuItem>
                ) : (
                  <>
                    <MenuItem
                      icon={<UserRound />}
                      onSelect={() => {
                        close()
                        onChange({ kind: kind === 'mine' ? 'follow' : 'mine' })
                      }}
                    >
                      {kind === 'mine' ? t('Move to Waiting on') : t('Move to Mine')}
                    </MenuItem>
                    <MenuItem
                      icon={<CalendarClock />}
                      onSelect={() => {
                        close()
                        setPickingDue(true)
                      }}
                    >
                      {task.dueDate ? t('Change the due date') : t('Set a due date')}
                    </MenuItem>
                    <div className="my-1 h-px bg-border" />
                    <MenuItem
                      icon={<Trash2 />}
                      destructive
                      onSelect={() => {
                        close()
                        onChange({ status: 'dropped' })
                      }}
                    >
                      {t('Discard')}
                    </MenuItem>
                  </>
                )}
              </>
            )}
          </Menu>
        )}
      </div>
    </li>
  )
}

function NewTaskForm({
  kind,
  onCancel,
  onCreated
}: {
  kind: TaskKind
  onCancel(): void
  onCreated(task: Task): void
}): React.JSX.Element {
  const { folders } = useShell()
  const [text, setText] = useState('')
  const [taskKind, setTaskKind] = useState<TaskKind>(kind === 'triage' ? 'mine' : kind)
  const [owner, setOwner] = useState('')
  const [folderId, setFolderId] = useState<number | null>(null)
  const [dueDate, setDueDate] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function save(): Promise<void> {
    setBusy(true)
    setError(null)
    try {
      onCreated(
        await window.marola.createTask({
          text,
          kind: taskKind,
          owner: taskKind === 'follow' ? owner : 'You',
          folderId,
          dueDate: dueDate || null
        })
      )
    } catch (saveError) {
      setError(errorMessage(saveError))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form
      id="task-form"
      className="mt-6 space-y-3 rounded-xl border border-border bg-card p-4"
      onSubmit={(event) => {
        event.preventDefault()
        void save()
      }}
    >
      <input
        id="task-text"
        autoFocus
        className={cn(inputClass, 'h-10')}
        placeholder={t('What needs to be done?')}
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Select
          id="task-kind"
          aria-label={t('List')}
          value={taskKind}
          onChange={(event) => setTaskKind(event.target.value as TaskKind)}
        >
          <option value="mine">{tc('new task', 'Mine')}</option>
          <option value="follow">{t('Waiting on someone')}</option>
        </Select>
        {taskKind === 'follow' && (
          <input
            id="task-owner"
            className={cn(inputClass, 'h-8 w-44')}
            placeholder={t('Whose task')}
            value={owner}
            onChange={(event) => setOwner(event.target.value)}
          />
        )}
        <Select
          id="task-folder"
          aria-label={t('Folder')}
          value={folderId ?? ''}
          onChange={(event) => setFolderId(event.target.value ? Number(event.target.value) : null)}
        >
          <option value="">{t('No folder')}</option>
          {folders.map((folder) => (
            <option key={folder.id} value={folder.id}>
              {folder.name}
            </option>
          ))}
        </Select>
        <input
          id="task-due"
          type="date"
          aria-label={t('Due date')}
          className={cn(inputClass, 'h-8 w-40')}
          value={dueDate}
          onChange={(event) => setDueDate(event.target.value)}
        />
        <div className="ml-auto flex items-center gap-1">
          <Button variant="ghost" size="sm" onClick={onCancel}>
            {t('Cancel')}
          </Button>
          <Button id="task-save" type="submit" size="sm" disabled={busy || !text.trim()}>
            {t('Create')}
          </Button>
        </div>
      </div>
      {error && <Alert tone="danger">{error}</Alert>}
    </form>
  )
}
