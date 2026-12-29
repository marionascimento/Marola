import { DatabaseSync } from 'node:sqlite'
import { APP_CATEGORIES, parseStyles, type AppCategory } from '../../shared/dictation-format'
import { DICTATION_KEYS, type DictationKey } from '../../shared/dictation-keys'
import { withoutEchoes } from '../../shared/echo'
import { normalizeNotes } from '../../shared/notes'
import type { FolderHistoryItem } from '../../shared/folder-match'
import { getLocale, isLanguageSetting, t, type LanguageSetting } from '../../shared/i18n'
import { folderColor, folderIcon, type Folder, type FolderInput } from '../../shared/folders'
import { resolveDue, sameTask, taskKind } from '../../shared/tasks'
import {
  cleanSections,
  DEFAULT_TEMPLATE,
  isBuiltinTemplate,
  mergeTemplates,
  templateIcon,
  type TemplateInfo,
  type TemplateInput
} from '../../shared/templates'
import { AI_PROVIDERS } from '../../shared/types'
import type {
  ActionItem,
  AiChanges,
  AiKeyProvider,
  AudioChannel,
  ChatMessage,
  ChatTarget,
  ClaudeModel,
  DictationChanges,
  DictationEntry,
  EventOrigin,
  MeetingDetail,
  MeetingNotes,
  MeetingSummary,
  NewTask,
  NotesLanguage,
  Settings,
  StoredSegment,
  Task,
  TaskChanges,
  TaskFilter,
  TranscriptSegment
} from '../../shared/types'

// Each position is a migration; its index + 1 becomes the database `user_version`.
const MIGRATIONS = [
  `
  create table meetings (
    id integer primary key,
    title text,
    started_at integer not null,
    ended_at integer,
    notes_json text,
    notes_error text
  );
  create table segments (
    id integer primary key,
    meeting_id integer not null references meetings(id) on delete cascade,
    channel text not null,
    start_sec real not null,
    end_sec real not null,
    text text not null
  );
  create index segments_by_meeting on segments(meeting_id, start_sec);
  -- The search ignores accents.
  create virtual table segments_fts using fts5(
    text, content='segments', content_rowid='id', tokenize='unicode61 remove_diacritics 2'
  );
  create trigger segments_fts_insert after insert on segments begin
    insert into segments_fts(rowid, text) values (new.id, new.text);
  end;
  create trigger segments_fts_delete after delete on segments begin
    insert into segments_fts(segments_fts, rowid, text) values ('delete', old.id, old.text);
  end;
  -- Title and notes, kept by hand in saveNotes and deleteMeeting.
  create virtual table notes_fts using fts5(title, body, tokenize='unicode61 remove_diacritics 2');
  create table settings (key text primary key, value text not null);
  `,
  `alter table meetings add column participants text;`,
  `alter table segments add column speaker text;
   alter table meetings add column speaker_names text;`,
  `alter table meetings add column template text;
   alter table meetings add column my_notes text;`,
  // Conversations with the AI; a null meeting_id is the conversation about all meetings.
  `create table chat_messages (
     id integer primary key,
     meeting_id integer references meetings(id) on delete cascade,
     role text not null,
     text text not null,
     created_at integer not null
   );
   create index chat_by_meeting on chat_messages(meeting_id, id);`,
  // Note templates edited or created by the user (the built-in ones live in shared/templates.ts; a row with
  // the id of a built-in one is its edited version) and folders, one per meeting.
  `create table templates (
     id text primary key,
     name text not null,
     description text not null default '',
     instructions text not null,
     created_at integer not null,
     updated_at integer not null
   );
   create table folders (
     id integer primary key,
     name text not null,
     description text not null default '',
     icon text not null default 'folder',
     color text not null default 'grafite',
     created_at integer not null
   );
   alter table meetings add column folder_id integer references folders(id) on delete set null;
   create index meetings_by_folder on meetings(folder_id, started_at);
   -- Conversation about the meetings of a folder (null meeting_id and the folder's folder_id).
   alter table chat_messages add column folder_id integer references folders(id) on delete cascade;`,
  // Structured templates: icon, meeting context and sections (the free-form instructions used before become
  // the context).
  `create table templates_new (
     id text primary key,
     name text not null,
     icon text not null default 'file-text',
     context text not null default '',
     sections_json text not null default '[]',
     created_at integer not null,
     updated_at integer not null
   );
   insert into templates_new (id, name, context, created_at, updated_at)
     select id, name, instructions, created_at, updated_at from templates;
   drop table templates;
   alter table templates_new rename to templates;`,
  // Tasks: the action items of the notes (synced in saveNotes) and the ones created by hand, with a status.
  // `touched` marks the ones the user changed: regenerating the notes leaves them alone. `folder_id` only on
  // standalone tasks; the ones from a meeting stay in the meeting's folder.
  `create table tasks (
     id integer primary key,
     meeting_id integer references meetings(id) on delete cascade,
     folder_id integer references folders(id) on delete set null,
     text text not null,
     owner text,
     kind text not null,
     due_text text,
     due_date text,
     status text not null default 'open',
     source text not null default 'notes',
     touched integer not null default 0,
     created_at integer not null,
     updated_at integer not null,
     done_at integer
   );
   create index tasks_by_meeting on tasks(meeting_id);
   -- Folder the summary suggested for a meeting without one.
   alter table meetings add column suggested_folder_id integer references folders(id) on delete set null;`,
  // Where the meeting came from, when it gets a calendar event: the calendar account and the domains of the
  // guests (the user's own first, separated by spaces). With them, the folder of the next meetings follows
  // what the user did with the earlier ones (shared/folder-match.ts).
  `alter table meetings add column calendar_account text;
   alter table meetings add column event_domains text;`,
  // Dictation: the last dictated texts (pasted or left on the clipboard), without the audio.
  `create table dictations (
    id integer primary key,
    created_at integer not null,
    app_name text,
    category text not null,
    text text not null,
    status text not null
  );`,
  // Ids of the built-in templates and folder colors in English. The default of folders.color is still
  // the old id (SQLite cannot change it), so createFolder always writes the color.
  `update meetings set template = case template
     when 'geral' then 'general' when 'um-a-um' then 'one-on-one' when 'cliente' then 'client'
     when 'projeto' then 'project' when 'entrevista' then 'interview' end
     where template in ('geral', 'um-a-um', 'cliente', 'projeto', 'entrevista');
   update templates set id = case id
     when 'geral' then 'general' when 'um-a-um' then 'one-on-one' when 'cliente' then 'client'
     when 'projeto' then 'project' when 'entrevista' then 'interview' end
     where id in ('geral', 'um-a-um', 'cliente', 'projeto', 'entrevista');
   update folders set color = case color
     when 'grafite' then 'graphite' when 'azul' then 'blue' when 'verde' then 'green'
     when 'roxo' then 'purple' when 'ambar' then 'amber' end
     where color in ('grafite', 'azul', 'verde', 'roxo', 'ambar');`
]

// Dictations kept in the history.
const DICTATION_HISTORY = 50

// Folder of a task: the meeting's or, for standalone tasks, its own.
const TASK_FOLDER = 'case when t.meeting_id is null then t.folder_id else m.folder_id end'

// Filter of the meetings list, applied in SQL.
export interface MeetingFilter {
  // Only the ones in the folder; null, only the ones without a folder. Without the field, from any folder.
  folderId?: number | null
  // Meeting start (Date.now()) from `since` to `until`, both inclusive.
  since?: number
  until?: number
  // How many at most (default 200).
  limit?: number
}

interface MeetingRow {
  id: number
  title: string | null
  participants: string | null
  speaker_names: string | null
  template: string | null
  my_notes: string | null
  started_at: number
  ended_at: number | null
  notes_json: string | null
  notes_error: string | null
  folder_id: number | null
  suggested_folder_id: number | null
  calendar_account: string | null
  event_domains: string | null
}

interface TaskRow {
  id: number
  meeting_id: number | null
  text: string
  owner: string | null
  kind: Task['kind']
  due_text: string | null
  due_date: string | null
  status: Task['status']
  touched: number
  created_at: number
  done_at: number | null
  meeting_title: string | null
  meeting_started_at: number | null
  folder: number | null
}

// Meetings, transcript segments and notes, in a local SQLite database (node:sqlite). Segments are written as
// they arrive: if the app crashes in the middle of the meeting, what was already transcribed is safe.
export class MeetingStore {
  private readonly db: DatabaseSync

  constructor(file: string) {
    this.db = new DatabaseSync(file)
    // The app and the MCP server (src/mcp/server.ts) write to the same file: whoever arrives while the other
    // is writing waits instead of failing.
    this.db.exec('pragma journal_mode = wal; pragma foreign_keys = on; pragma busy_timeout = 5000;')
    this.migrate()
    // Notes written before tasks existed become tasks once.
    if (this.getSetting('tasksBackfilled') === null) {
      const rows = this.db.prepare('select id from meetings where notes_json is not null').all() as unknown as {
        id: number
      }[]
      for (const { id } of rows) {
        const { notes } = this.getMeeting(id)
        if (notes) this.syncTasks(id, notes.actionItems)
      }
      this.setSetting('tasksBackfilled', '1')
    }
  }

  createMeeting(
    startedAt: number,
    participants: string | null = null,
    template = DEFAULT_TEMPLATE,
    title: string | null = null,
    folderId: number | null = null,
    origin: EventOrigin | null = null
  ): number {
    const id = Number(
      this.db
        .prepare('insert into meetings (started_at, participants, template, title, folder_id) values (?, ?, ?, ?, ?)')
        .run(startedAt, participants, template, title, folderId).lastInsertRowid
    )
    if (origin) this.setOrigin(id, origin)
    return id
  }

  // The meeting got a calendar event (at the start or during the recording).
  setOrigin(meetingId: number, origin: EventOrigin): void {
    this.db
      .prepare('update meetings set calendar_account = ?, event_domains = ? where id = ?')
      .run(origin.account, origin.domains.join(' ') || null, meetingId)
  }

  // The most recent meetings that are in a folder, to choose the folder of the next ones.
  folderHistory(limit = 300): FolderHistoryItem[] {
    const rows = this.db
      .prepare(
        `select folder_id, title, participants, calendar_account, event_domains from meetings
         where folder_id is not null order by started_at desc limit ?`
      )
      .all(limit) as unknown as Pick<MeetingRow, 'folder_id' | 'title' | 'participants' | 'calendar_account' | 'event_domains'>[]
    return rows.map((row) => ({
      folderId: row.folder_id!,
      title: row.title,
      participants: row.participants,
      account: row.calendar_account,
      domains: (row.event_domains ?? '').split(' ').filter(Boolean)
    }))
  }

  // Puts the meeting in a folder, or takes it out (null); the folder suggestion no longer applies.
  setFolder(meetingId: number, folderId: number | null): void {
    this.db.prepare('update meetings set folder_id = ?, suggested_folder_id = null where id = ?').run(folderId, meetingId)
  }

  // Suggestion from the summary, only for a meeting without a folder.
  setSuggestedFolder(meetingId: number, folderId: number | null): void {
    this.db
      .prepare('update meetings set suggested_folder_id = ? where id = ? and folder_id is null')
      .run(folderId, meetingId)
  }

  acceptSuggestedFolder(meetingId: number): void {
    const { suggestedFolderId } = this.getMeeting(meetingId)
    if (suggestedFolderId !== null) this.setFolder(meetingId, suggestedFolderId)
  }

  dismissSuggestedFolder(meetingId: number): void {
    this.db.prepare('update meetings set suggested_folder_id = null where id = ?').run(meetingId)
  }

  // Segments of the system channel, to link to the diarization speakers and the call names.
  systemSegments(meetingId: number): { id: number; startSec: number; endSec: number; speaker: string | null }[] {
    return this.db
      .prepare(
        `select id, start_sec as startSec, end_sec as endSec, speaker
         from segments where meeting_id = ? and channel = 'system' order by start_sec`
      )
      .all(meetingId) as unknown as { id: number; startSec: number; endSec: number; speaker: string | null }[]
  }

  setSpeakers(meetingId: number, speakers: Map<number, string>): void {
    const update = this.db.prepare('update segments set speaker = ? where id = ? and meeting_id = ?')
    for (const [segmentId, speaker] of speakers) update.run(speaker, segmentId, meetingId)
  }

  setSpeakerNames(meetingId: number, names: Record<string, string>): void {
    this.db.prepare('update meetings set speaker_names = ? where id = ?').run(JSON.stringify(names), meetingId)
  }

  setParticipants(meetingId: number, participants: string | null): void {
    this.db.prepare('update meetings set participants = ? where id = ?').run(participants, meetingId)
  }

  setTemplate(meetingId: number, template: string): void {
    this.db.prepare('update meetings set template = ? where id = ?').run(template, meetingId)
  }

  // Notes taken during the meeting; saved while the user types.
  setMyNotes(meetingId: number, myNotes: string): void {
    this.db.prepare('update meetings set my_notes = ? where id = ?').run(myNotes.trim() ? myNotes : null, meetingId)
    this.indexNotes(meetingId)
  }

  // With notes, the title lives in them too; both go together. Without a title (null), the AI gives one in
  // the notes.
  setTitle(meetingId: number, title: string | null): void {
    const notes = parseNotesJson(this.meetingRow(meetingId).notes_json)
    if (notes && title) {
      this.saveNotes(meetingId, { ...notes, title })
    } else {
      this.db.prepare('update meetings set title = ? where id = ?').run(title, meetingId)
      this.indexNotes(meetingId)
    }
  }

  addSegment(meetingId: number, channel: AudioChannel, segment: TranscriptSegment): void {
    this.db
      .prepare('insert into segments (meeting_id, channel, start_sec, end_sec, text) values (?, ?, ?, ?, ?)')
      .run(meetingId, channel, segment.startSec, segment.endSec, segment.text)
  }

  finishMeeting(meetingId: number, endedAt: number): void {
    this.db.prepare('update meetings set ended_at = ? where id = ?').run(endedAt, meetingId)
  }

  // "Continue": the meeting records again and has no end until it stops.
  reopenMeeting(meetingId: number): void {
    this.db.prepare('update meetings set ended_at = null where id = ?').run(meetingId)
  }

  // Meetings left without an end (the app closed or crashed halfway, or hung at the start). With nothing
  // transcribed or written down, they are deleted; with content, they end at the last segment.
  closeInterrupted(): number {
    const rows = this.db
      .prepare(
        `select m.id, m.started_at as startedAt, m.my_notes as myNotes,
                (select max(end_sec) from segments s where s.meeting_id = m.id) as lastSec
         from meetings m where m.ended_at is null`
      )
      .all() as unknown as { id: number; startedAt: number; myNotes: string | null; lastSec: number | null }[]
    for (const row of rows) {
      if (row.lastSec === null && !row.myNotes?.trim()) this.deleteMeeting(row.id)
      else this.finishMeeting(row.id, row.startedAt + Math.round((row.lastSec ?? 0) * 1000))
    }
    return rows.length
  }

  // Deletes the microphone segments that are an echo of the system audio (see shared/echo.ts).
  removeEchoes(meetingId: number): number {
    const rows = this.db
      .prepare(
        `select id, channel, start_sec as startSec, end_sec as endSec, text
         from segments where meeting_id = ? order by start_sec`
      )
      .all(meetingId) as unknown as (StoredSegment & { id: number })[]
    const kept = new Set(withoutEchoes(rows).map((row) => row.id))
    const echoes = rows.filter((row) => !kept.has(row.id))
    const remove = this.db.prepare('delete from segments where id = ?')
    for (const echo of echoes) remove.run(echo.id)
    return echoes.length
  }

  saveNotes(meetingId: number, notes: MeetingNotes): void {
    this.db
      .prepare('update meetings set title = ?, notes_json = ?, notes_error = null where id = ?')
      .run(notes.title, JSON.stringify(notes), meetingId)
    this.indexNotes(meetingId)
    this.syncTasks(meetingId, notes.actionItems)
  }

  // The meeting's tasks follow the action items of the notes (generated or edited by hand). The ones the user
  // touched (checked, edited, sorted) stay as they are; the others are updated by the action item with the
  // same text or removed; a new action item comes in open. Keeps the ids of the ones that remain, which the
  // MCP may be using.
  private syncTasks(meetingId: number, items: ActionItem[]): void {
    const { started_at: startedAt } = this.meetingRow(meetingId)
    const existing = this.db
      .prepare("select id, text, touched, status from tasks where meeting_id = ? and source = 'notes'")
      .all(meetingId) as unknown as { id: number; text: string; touched: number; status: Task['status'] }[]
    const kept = existing.filter((task) => task.touched === 1 || task.status !== 'open')
    let free = existing.filter((task) => !kept.includes(task))
    const now = Date.now()
    this.db.exec('begin')
    try {
      for (const item of items) {
        if (kept.some((task) => sameTask(task.text, item.task))) continue
        const due = item.dueDate ?? resolveDue(item.due, startedAt)
        const same = free.find((task) => sameTask(task.text, item.task))
        if (same) {
          free = free.filter((task) => task !== same)
          this.db
            .prepare('update tasks set text = ?, owner = ?, kind = ?, due_text = ?, due_date = ?, updated_at = ? where id = ?')
            .run(item.task, item.owner, taskKind(item.owner), item.due, due, now, same.id)
        } else {
          this.db
            .prepare(
              `insert into tasks (meeting_id, text, owner, kind, due_text, due_date, created_at, updated_at)
               values (?, ?, ?, ?, ?, ?, ?, ?)`
            )
            .run(meetingId, item.task, item.owner, taskKind(item.owner), item.due, due, now, now)
        }
      }
      const remove = this.db.prepare('delete from tasks where id = ?')
      for (const task of free) remove.run(task.id)
      this.db.exec('commit')
    } catch (error) {
      this.db.exec('rollback')
      throw error
    }
  }

  // Open by default, the closest due dates first and the ones without a due date at the end.
  listTasks(filter: TaskFilter = {}): Task[] {
    const where: string[] = []
    const params: (string | number | null)[] = []
    const status = filter.status ?? 'open'
    if (status !== 'all') {
      where.push('t.status = ?')
      params.push(status)
    }
    if (filter.kind) {
      where.push('t.kind = ?')
      params.push(filter.kind)
    }
    if (filter.meetingId !== undefined) {
      where.push('t.meeting_id = ?')
      params.push(filter.meetingId)
    }
    if (filter.folderId !== undefined) {
      where.push(filter.folderId === null ? `${TASK_FOLDER} is null` : `${TASK_FOLDER} = ?`)
      if (filter.folderId !== null) params.push(filter.folderId)
    }
    return this.selectTasks(where, params)
  }

  getTask(taskId: number): Task {
    const [task] = this.selectTasks(['t.id = ?'], [taskId])
    if (!task) throw new Error(t('Task {id} not found.', { id: taskId }))
    return task
  }

  private selectTasks(where: string[], params: (string | number | null)[]): Task[] {
    const rows = this.db
      .prepare(
        `select t.*, m.title as meeting_title, m.started_at as meeting_started_at, ${TASK_FOLDER} as folder
         from tasks t left join meetings m on m.id = t.meeting_id
         ${where.length > 0 ? `where ${where.join(' and ')}` : ''}
         order by t.due_date is null, t.due_date, m.started_at desc, t.id`
      )
      .all(...params) as unknown as TaskRow[]
    return rows.map(taskFromRow)
  }

  // Marks the task as touched by the user: regenerating the notes does not undo it.
  updateTask(taskId: number, changes: TaskChanges): Task {
    const task = this.getTask(taskId)
    const owner = changes.owner !== undefined ? changes.owner?.trim() || null : task.owner
    const kind = changes.kind ?? (changes.owner !== undefined ? taskKind(owner) : task.kind)
    const status = changes.status ?? task.status
    const dueChanged = changes.dueDate !== undefined && changes.dueDate !== task.dueDate
    const now = Date.now()
    this.db
      .prepare(
        `update tasks set text = ?, owner = ?, kind = ?, due_date = ?, due_text = ?, status = ?, touched = 1,
                updated_at = ?, done_at = ? where id = ?`
      )
      .run(
        changes.text?.trim() || task.text,
        owner,
        kind,
        dueChanged ? (changes.dueDate ?? null) : task.dueDate,
        // The due date as it was said no longer applies when the user changes the date.
        dueChanged ? null : task.dueText,
        status,
        now,
        status === 'open' ? null : status === task.status ? task.doneAt : now,
        taskId
      )
    return this.getTask(taskId)
  }

  // The same change to several at once (complete in bulk, and undo): all or none.
  updateTasks(taskIds: number[], changes: TaskChanges): Task[] {
    this.db.exec('begin')
    try {
      const tasks = taskIds.map((taskId) => this.updateTask(taskId, changes))
      this.db.exec('commit')
      return tasks
    } catch (error) {
      this.db.exec('rollback')
      throw error
    }
  }

  createTask(input: NewTask): Task {
    const now = Date.now()
    const meetingId = input.meetingId ?? null
    const id = Number(
      this.db
        .prepare(
          `insert into tasks (meeting_id, folder_id, text, owner, kind, due_date, source, touched, created_at, updated_at)
           values (?, ?, ?, ?, ?, ?, 'manual', 1, ?, ?)`
        )
        .run(
          meetingId,
          meetingId === null ? (input.folderId ?? null) : null,
          input.text.trim(),
          input.owner?.trim() || null,
          input.kind,
          input.dueDate ?? null,
          now,
          now
        ).lastInsertRowid
    )
    return this.getTask(id)
  }

  // How many open tasks a list has (the number next to "Tasks" in the sidebar).
  openTaskCount(kind: Task['kind'] = 'mine'): number {
    const row = this.db.prepare("select count(*) as count from tasks where status = 'open' and kind = ?").get(kind) as {
      count: number
    }
    return row.count
  }

  // Title, notes and the user's own notes go into the search, in one row per meeting. Runs at every pause
  // while typing notes: only the meeting row, without the transcript.
  private indexNotes(meetingId: number): void {
    const row = this.meetingRow(meetingId)
    const notes = parseNotesJson(row.notes_json)
    this.db.prepare('delete from notes_fts where rowid = ?').run(meetingId)
    this.db
      .prepare('insert into notes_fts (rowid, title, body) values (?, ?, ?)')
      .run(meetingId, row.title ?? '', [notes ? notesText(notes) : '', row.my_notes ?? ''].join('\n'))
  }

  // The meeting row, without the transcript segments.
  private meetingRow(meetingId: number): MeetingRow {
    const row = this.db.prepare('select * from meetings where id = ?').get(meetingId) as unknown as MeetingRow | undefined
    if (!row) throw new Error(t('Meeting {id} not found.', { id: meetingId }))
    return row
  }

  hasMeeting(meetingId: number): boolean {
    return this.db.prepare('select 1 from meetings where id = ?').get(meetingId) !== undefined
  }

  // How many meetings are in the folder (null: without a folder). Folders already come with their count.
  countMeetings(folderId: number | null): number {
    const { count } = this.db.prepare('select count(*) as count from meetings where folder_id is ?').get(folderId) as { count: number }
    return count
  }

  saveNotesError(meetingId: number, message: string): void {
    this.db.prepare('update meetings set notes_error = ? where id = ?').run(message, meetingId)
  }

  // Without a search, the most recent meetings. With one, those with the term in the transcript, the title or
  // the notes. The filter (or just the folder id) goes into the SQL, before the limit: a range older than the
  // 200 most recent also comes back.
  listMeetings(query?: string, filter: number | MeetingFilter = {}): MeetingSummary[] {
    const { folderId, since, until, limit = 200 } = typeof filter === 'number' ? { folderId: filter } : filter
    const conditions: string[] = []
    const params: (number | null)[] = []
    if (folderId !== undefined) {
      conditions.push('m.folder_id is ?')
      params.push(folderId)
    }
    if (since !== undefined) {
      conditions.push('m.started_at >= ?')
      params.push(since)
    }
    if (until !== undefined) {
      conditions.push('m.started_at <= ?')
      params.push(until)
    }
    const where = conditions.length > 0 ? `where ${conditions.join(' and ')}` : ''
    const match = query ? ftsQuery(query) : null
    if (!match) {
      const rows = this.db
        .prepare(`select m.* from meetings m ${where} order by m.started_at desc limit ?`)
        .all(...params, limit) as unknown as MeetingRow[]
      return rows.map((row) => summary(row))
    }
    const rows = this.db
      .prepare(
        `select m.*, hits.match from meetings m join (
           select s.meeting_id, snippet(segments_fts, 0, '[', ']', '…', 12) as match
           from segments_fts join segments s on s.id = segments_fts.rowid
           where segments_fts match ?
           union all
           select rowid as meeting_id, snippet(notes_fts, -1, '[', ']', '…', 12) as match
           from notes_fts where notes_fts match ?
         ) hits on hits.meeting_id = m.id
         ${where}
         group by m.id
         order by m.started_at desc
         limit ?`
      )
      .all(match, match, ...params, limit) as unknown as (MeetingRow & { match: string })[]
    return rows.map((row) => ({ ...summary(row), match: row.match }))
  }

  getMeeting(meetingId: number): MeetingDetail {
    const row = this.meetingRow(meetingId)
    const segments = this.db
      .prepare(
        `select channel, start_sec as startSec, end_sec as endSec, text, speaker
         from segments where meeting_id = ? order by start_sec`
      )
      .all(meetingId) as unknown as StoredSegment[]
    return {
      id: row.id,
      title: row.title,
      participants: row.participants,
      speakerNames: row.speaker_names ? (JSON.parse(row.speaker_names) as Record<string, string>) : {},
      startedAt: row.started_at,
      endedAt: row.ended_at,
      template: row.template ?? DEFAULT_TEMPLATE,
      folderId: row.folder_id,
      suggestedFolderId: row.suggested_folder_id,
      myNotes: row.my_notes ?? '',
      notes: parseNotesJson(row.notes_json),
      notesError: row.notes_error,
      segments
    }
  }

  // Meetings with notes, generated or the user's own, without the transcript, for questions about all of them
  // (or about the ones in a folder).
  meetingsForChat(limit: number, folderId?: number): MeetingDetail[] {
    const rows = this.db
      .prepare(
        `select id from meetings where (notes_json is not null or my_notes is not null)
           and (?1 is null or folder_id = ?1)
         order by started_at desc limit ?2`
      )
      .all(folderId ?? null, limit) as unknown as { id: number }[]
    return rows.map(({ id }) => ({ ...this.getMeeting(id), segments: [] }))
  }

  listChat(target: ChatTarget): ChatMessage[] {
    const [meetingId, folderId] = chatColumns(target)
    return this.db
      .prepare(
        `select id, role, text, created_at as createdAt from chat_messages
         where meeting_id is ? and folder_id is ? order by id`
      )
      .all(meetingId, folderId) as unknown as ChatMessage[]
  }

  addChat(target: ChatTarget, role: ChatMessage['role'], text: string): ChatMessage {
    const [meetingId, folderId] = chatColumns(target)
    const createdAt = Date.now()
    const id = Number(
      this.db
        .prepare('insert into chat_messages (meeting_id, folder_id, role, text, created_at) values (?, ?, ?, ?, ?)')
        .run(meetingId, folderId, role, text, createdAt).lastInsertRowid
    )
    return { id, role, text, createdAt }
  }

  clearChat(target: ChatTarget): void {
    const [meetingId, folderId] = chatColumns(target)
    this.db.prepare('delete from chat_messages where meeting_id is ? and folder_id is ?').run(meetingId, folderId)
  }

  listFolders(): Folder[] {
    const rows = this.db
      .prepare(
        `select f.id, f.name, f.description, f.icon, f.color,
                (select count(*) from meetings m where m.folder_id = f.id) as meetings
         from folders f`
      )
      .all() as unknown as Folder[]
    return rows
      .map((row) => ({ ...row, icon: folderIcon(row.icon), color: folderColor(row.color) }))
      .sort((a, b) => a.name.localeCompare(b.name, getLocale(), { sensitivity: 'base' }))
  }

  getFolder(folderId: number): Folder {
    const folder = this.listFolders().find((item) => item.id === folderId)
    if (!folder) throw new Error(t('Folder {id} not found.', { id: folderId }))
    return folder
  }

  createFolder(input: FolderInput): Folder {
    const id = Number(
      this.db
        .prepare('insert into folders (name, description, icon, color, created_at) values (?, ?, ?, ?, ?)')
        .run(input.name, input.description, input.icon, input.color, Date.now()).lastInsertRowid
    )
    return this.getFolder(id)
  }

  updateFolder(folderId: number, input: FolderInput): void {
    this.db
      .prepare('update folders set name = ?, description = ?, icon = ?, color = ? where id = ?')
      .run(input.name, input.description, input.icon, input.color, folderId)
  }

  // The meetings of the folder remain (without a folder); the conversation about the folder goes with it.
  deleteFolder(folderId: number): void {
    this.db.prepare('delete from folders where id = ?').run(folderId)
  }

  // The built-in ones (with the user's edits) and the user's own, with how many meetings use each.
  listTemplates(): TemplateInfo[] {
    const rows = this.db
      .prepare('select id, name, icon, context, sections_json as sections from templates order by created_at')
      .all() as unknown as { id: string; name: string; icon: string; context: string; sections: string }[]
    const saved = rows.map((row) => ({
      ...row,
      icon: templateIcon(row.icon),
      sections: cleanSections(JSON.parse(row.sections))
    }))
    const counts = this.db
      .prepare('select template, count(*) as uses from meetings where template is not null group by template')
      .all() as unknown as { template: string; uses: number }[]
    return mergeTemplates(saved, Object.fromEntries(counts.map((row) => [row.template, row.uses])))
  }

  // Without an id, creates a template for the user; with the id of a built-in one, saves its edited version.
  saveTemplate(input: TemplateInput): TemplateInfo {
    const id = input.id ?? `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
    const now = Date.now()
    this.db
      .prepare(
        `insert into templates (id, name, icon, context, sections_json, created_at, updated_at)
         values (?1, ?2, ?3, ?4, ?5, ?6, ?6)
         on conflict(id) do update set name = ?2, icon = ?3, context = ?4, sections_json = ?5, updated_at = ?6`
      )
      .run(id, input.name, input.icon, input.context, JSON.stringify(input.sections), now)
    return this.listTemplates().find((template) => template.id === id)!
  }

  // Restores a built-in template to the original.
  restoreTemplate(id: string): void {
    if (!isBuiltinTemplate(id)) throw new Error(t('Only built-in templates can be restored.'))
    this.db.prepare('delete from templates where id = ?').run(id)
  }

  // Deletes one of the user's templates; the meetings that used it move to General.
  deleteTemplate(id: string): void {
    if (isBuiltinTemplate(id)) throw new Error(t('Built-in templates cannot be deleted, only restored.'))
    this.db.prepare('delete from templates where id = ?').run(id)
    this.db.prepare('update meetings set template = ? where template = ?').run(DEFAULT_TEMPLATE, id)
  }

  deleteMeeting(meetingId: number): void {
    this.db.prepare('delete from notes_fts where rowid = ?').run(meetingId)
    this.db.prepare('delete from meetings where id = ?').run(meetingId)
  }

  // Read at every change of the apps using the microphone and in several places of main: the settings come
  // from a single select, not one per key.
  getSettings(): Settings {
    const rows = this.db.prepare('select key, value from settings').all() as unknown as { key: string; value: string }[]
    const values = new Map(rows.map((row) => [row.key, row.value]))
    const setting = (key: string): string | null => values.get(key) ?? null
    return {
      language: isLanguageSetting(setting('language')) ? (setting('language') as LanguageSetting) : 'system',
      notesLanguage: notesLanguage(setting('notesLanguage')),
      ai: {
        provider: AI_PROVIDERS.find((id) => id === setting('aiProvider')) ?? 'claude-code',
        models: Object.fromEntries(AI_PROVIDERS.flatMap((id) => (setting(`aiModel:${id}`) ? [[id, setting(`aiModel:${id}`)!]] : []))),
        openaiBaseUrl: setting('openaiBaseUrl'),
        keys: { anthropic: setting('aiKey:anthropic') !== null, openai: setting('aiKey:openai') !== null }
      },
      // Parakeet Ultra needs the Neural Engine of the Mac.
      engine: process.platform === 'darwin' && setting('engine') !== 'sherpa' ? 'ultra' : 'sherpa',
      claudeConfigDir: setting('claudeConfigDir'),
      vocabulary: setting('vocabulary') ?? '',
      claudeModel: claudeModel(setting('claudeModel')),
      callAlerts: setting('callAlerts') !== 'off',
      trayIcon: setting('trayIcon') !== 'off',
      autoStop: setting('autoStop') !== 'off',
      meetNames: setting('meetNames') !== 'off',
      dictation: {
        enabled: setting('dictation') === 'on',
        key: dictationKey(setting('dictationKey')),
        dictionary: setting('dictationDictionary') ?? '',
        styles: parseStyles(setting('dictationStyles')),
        // Defaults: screen context, learning and muting on; sounds off.
        screenContext: setting('dictationScreenContext') !== 'off',
        autoLearn: setting('dictationAutoLearn') !== 'off',
        sounds: setting('dictationSounds') === 'on',
        muteAudio: setting('dictationMuteAudio') !== 'off'
      }
    }
  }

  setLanguage(language: LanguageSetting): void {
    this.setSetting('language', language === 'system' ? null : language)
  }

  setNotesLanguage(language: NotesLanguage): void {
    this.setSetting('notesLanguage', language === 'meeting' ? null : language)
  }

  setAi(changes: AiChanges): void {
    if (changes.provider !== undefined) this.setSetting('aiProvider', changes.provider)
    if (changes.model !== undefined) this.setSetting(`aiModel:${changes.model.provider}`, changes.model.model?.trim() || null)
    if (changes.openaiBaseUrl !== undefined) this.setSetting('openaiBaseUrl', changes.openaiBaseUrl?.trim() || null)
  }

  // The key as encrypted by the caller (safeStorage, backed by the macOS keychain); never plain text.
  setEncryptedAiKey(provider: AiKeyProvider, encrypted: string | null): void {
    this.setSetting(`aiKey:${provider}`, encrypted)
  }

  encryptedAiKey(provider: AiKeyProvider): string | null {
    return this.getSetting(`aiKey:${provider}`)
  }

  setDictation(changes: DictationChanges): void {
    if (changes.enabled !== undefined) this.setSetting('dictation', changes.enabled ? 'on' : null)
    if (changes.key !== undefined) this.setSetting('dictationKey', changes.key === 'fn' ? null : dictationKey(changes.key))
    if (changes.dictionary !== undefined) this.setSetting('dictationDictionary', changes.dictionary.trim() || null)
    if (changes.styles !== undefined) this.setSetting('dictationStyles', JSON.stringify(parseStyles(JSON.stringify(changes.styles))))
    if (changes.screenContext !== undefined) this.setSetting('dictationScreenContext', changes.screenContext ? null : 'off')
    if (changes.autoLearn !== undefined) this.setSetting('dictationAutoLearn', changes.autoLearn ? null : 'off')
    if (changes.sounds !== undefined) this.setSetting('dictationSounds', changes.sounds ? 'on' : null)
    if (changes.muteAudio !== undefined) this.setSetting('dictationMuteAudio', changes.muteAudio ? null : 'off')
  }

  addDictation(entry: Omit<DictationEntry, 'id'>): void {
    this.db
      .prepare('insert into dictations (created_at, app_name, category, text, status) values (?, ?, ?, ?, ?)')
      .run(entry.createdAt, entry.appName, entry.category, entry.text, entry.status)
    this.db
      .prepare('delete from dictations where id not in (select id from dictations order by id desc limit ?)')
      .run(DICTATION_HISTORY)
  }

  deleteDictation(id: number): void {
    this.db.prepare('delete from dictations where id = ?').run(id)
  }

  // With `limit`, only the most recent.
  listDictations(limit = DICTATION_HISTORY): DictationEntry[] {
    const rows = this.db
      .prepare('select id, created_at, app_name, category, text, status from dictations order by id desc limit ?')
      .all(limit) as { id: number; created_at: number; app_name: string | null; category: string; text: string; status: string }[]
    return rows.map((row) => ({
      id: row.id,
      createdAt: row.created_at,
      appName: row.app_name,
      category: APP_CATEGORIES.includes(row.category as AppCategory) ? (row.category as AppCategory) : 'other',
      text: row.text,
      status: row.status === 'copied' ? 'copied' : 'pasted'
    }))
  }

  setAutoStop(enabled: boolean): void {
    this.setSetting('autoStop', enabled ? null : 'off')
  }

  setMeetNames(enabled: boolean): void {
    this.setSetting('meetNames', enabled ? null : 'off')
  }

  setTrayIcon(enabled: boolean): void {
    this.setSetting('trayIcon', enabled ? null : 'off')
  }

  setCallAlerts(enabled: boolean): void {
    this.setSetting('callAlerts', enabled ? null : 'off')
  }

  setClaudeModel(model: ClaudeModel | null): void {
    this.setSetting('claudeModel', model)
  }

  setEngine(engine: Settings['engine']): void {
    this.setSetting('engine', engine)
  }

  setClaudeConfigDir(configDir: string | null): void {
    this.setSetting('claudeConfigDir', configDir)
  }

  setVocabulary(vocabulary: string): void {
    this.setSetting('vocabulary', vocabulary.trim() || null)
  }

  private getSetting(key: string): string | null {
    const row = this.db.prepare('select value from settings where key = ?').get(key) as { value: string } | undefined
    return row?.value ?? null
  }

  private setSetting(key: string, value: string | null): void {
    if (value === null) {
      this.db.prepare('delete from settings where key = ?').run(key)
    } else {
      this.db
        .prepare('insert into settings (key, value) values (?, ?) on conflict(key) do update set value = excluded.value')
        .run(key, value)
    }
  }

  close(): void {
    this.db.close()
  }

  private migrate(): void {
    const { user_version: version } = this.db.prepare('pragma user_version').get() as { user_version: number }
    for (let next = version; next < MIGRATIONS.length; next++) {
      this.db.exec('begin')
      try {
        this.db.exec(MIGRATIONS[next])
        this.db.exec(`pragma user_version = ${next + 1}`)
        this.db.exec('commit')
      } catch (error) {
        this.db.exec('rollback')
        throw error
      }
    }
  }
}

function dictationKey(value: string | null): DictationKey {
  return DICTATION_KEYS.includes(value as DictationKey) ? (value as DictationKey) : 'fn'
}

function notesLanguage(value: string | null): NotesLanguage {
  return value === 'en' || value === 'pt-BR' ? value : 'meeting'
}

function claudeModel(value: string | null): ClaudeModel | null {
  return value === 'opus' || value === 'sonnet' ? value : null
}

function summary(row: MeetingRow): MeetingSummary {
  return {
    id: row.id,
    title: row.title,
    startedAt: row.started_at,
    endedAt: row.ended_at,
    participants: row.participants,
    folderId: row.folder_id,
    suggestedFolderId: row.suggested_folder_id,
    hasNotes: row.notes_json !== null
  }
}

function taskFromRow(row: TaskRow): Task {
  return {
    id: row.id,
    text: row.text,
    owner: row.owner,
    kind: row.kind,
    dueText: row.due_text,
    dueDate: row.due_date,
    status: row.status,
    meetingId: row.meeting_id,
    meetingTitle: row.meeting_title,
    meetingStartedAt: row.meeting_started_at,
    folderId: row.folder,
    createdAt: row.created_at,
    doneAt: row.done_at
  }
}

// Columns (meeting_id, folder_id) of a conversation: about a meeting, a folder or all of them.
function chatColumns(target: ChatTarget): [number | null, number | null] {
  if (target === null) return [null, null]
  return typeof target === 'number' ? [target, null] : [null, target.folderId]
}

// The notes stored in the notes_json column (null without notes).
function parseNotesJson(json: string | null): MeetingNotes | null {
  return json ? normalizeNotes(JSON.parse(json)) : null
}

function notesText(notes: MeetingNotes): string {
  return [
    notes.summary,
    ...notes.sections.flatMap((section) => [section.heading, ...section.points.map((point) => point.text)]),
    ...notes.decisions,
    ...notes.actionItems.map((item) => [item.task, item.owner, item.due].filter(Boolean).join(' '))
  ].join('\n')
}

// Turns what the user typed into a safe FTS5 query: each word becomes a quoted prefix ("integra"* finds
// "integration") and all of them must appear.
function ftsQuery(input: string): string | null {
  const words = input
    .split(/\s+/)
    .map((word) => word.replace(/["*^:()]/g, ''))
    .filter((word) => word.length > 0)
  return words.length > 0 ? words.map((word) => `"${word}"*`).join(' ') : null
}
