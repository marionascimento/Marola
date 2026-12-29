import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { existsSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { z } from 'zod'
import { MeetingStore } from '../main/storage/meeting-store'
import type { Folder } from '../shared/folders'
import { meetingMarkdown } from '../shared/markdown'
import { cleanTaskChanges, displayOwner, groupTasks, isDueDate, localDate, taskKinds } from '../shared/tasks'
import { aiTranscriptText } from '../shared/transcript-text'
import type { MeetingSummary, Task, TaskKind } from '../shared/types'

// Marola's MCP server, for Claude Code and other agents: reads the meetings (summary and full
// transcript) and the tasks straight from marola.db, with the app open or closed, and changes tasks
// and folders. Runs on the system's Node, over stdio (stdout belongs to the protocol).
// Registration: claude mcp add marola --scope user -- node <project>/out/main/mcp.js
// An agent reads everything here, so it is always in English: this process never calls setLocale.

const INSTRUCTIONS = `Meetings recorded in Marola, the meeting notes app of the person you are talking to: full transcript, summary and tasks, organized in folders.
- Reply in the language the person is using, whatever the language of these texts. Meetings and notes can be in any language; keep names and quotes as they are.
- "You" in transcripts and as the owner of tasks is that person, the owner of Marola ("Você" in older notes).
- Tasks have a list (kind): mine are theirs; follow belong to someone else (owner) and they need to follow up; triage have no defined owner and wait for them to say whose they are. And a status: open, done or dropped (discarded).
- Due dates are YYYY-MM-DD dates in the Mac's time zone; the answers include today's date.
- To plan, start with list_tasks (open ones, by folder and due date) and use get_meeting when you need the context a task came from.
- Before marking as done, dropping, creating, changing the due date, owner or list, or moving a meeting to another folder, say what will change and wait for confirmation.`

function kindLabel(kind: TaskKind): string {
  return taskKinds().find((item) => item.id === kind)?.label ?? kind
}

// What folderParam accepts for "no folder"; the Portuguese forms are for people who use the app in it.
const NO_FOLDER = ['no folder', 'none', 'sem pasta', 'nenhuma']

// Folder by id, by name (ignoring case and accents) or "no folder".
const folderParam = z
  .union([z.number().int(), z.string().min(1)])
  .describe('Folder: the id, the name, or "no folder" for meetings outside any folder.')
// A YYYY-MM-DD day that exists (due date, or start and end of a range).
const dayParam = z.string().refine(isDueDate, 'Use a YYYY-MM-DD date that exists.')
const dueParam = dayParam.nullable().describe('Due date YYYY-MM-DD; null removes it.')

function createServer(store: MeetingStore): McpServer {
  const server = new McpServer({ name: 'marola', version: '1.0.0' }, { instructions: INSTRUCTIONS })

  function folderOf(value: number | string): number | null {
    const folders = store.listFolders()
    if (typeof value === 'number') {
      if (!folders.some((folder) => folder.id === value)) throw new Error(`Folder ${value} does not exist.`)
      return value
    }
    const name = fold(value)
    if (NO_FOLDER.includes(name)) return null
    const folder = folders.find((item) => fold(item.name) === name)
    if (!folder) {
      throw new Error(`Folder "${value}" does not exist. Folders: ${folders.map((item) => item.name).join(', ') || 'none'}.`)
    }
    return folder.id
  }

  server.registerTool(
    'list_folders',
    {
      title: 'Marola folders',
      description: 'Lists the folders with their description, number of meetings and open tasks in each list.',
      annotations: { readOnlyHint: true }
    },
    async () => {
      const folders = store.listFolders()
      const open = store.listTasks()
      const line = (id: number | null, name: string, description: string, count: number): string => {
        const tasks = open.filter((task) => task.folderId === id)
        const counts = taskKinds().map(
          (kind) => `${tasks.filter((task) => task.kind === kind.id).length} ${kind.label.toLowerCase()}`
        )
        return [
          `- ${id === null ? name : `[${id}] ${name}`}${description ? `: ${description}` : ''}`,
          `  ${count === 1 ? '1 meeting' : `${count} meetings`}; open tasks: ${counts.join(', ')}`
        ].join('\n')
      }
      return text(
        [
          ...folders.map((folder) => line(folder.id, folder.name, folder.description, folder.meetings)),
          line(null, 'No folder', '', store.countMeetings(null))
        ].join('\n')
      )
    }
  )

  server.registerTool(
    'list_meetings',
    {
      title: 'Marola meetings',
      description:
        'Lists the meetings, most recent first: id, date, title, folder (and the folder suggested by the summary, when the meeting has none) and participants.',
      inputSchema: {
        folder: folderParam.optional(),
        since: dayParam.optional().describe('Only from this date on (YYYY-MM-DD).'),
        until: dayParam.optional().describe('Only up to this date, inclusive (YYYY-MM-DD).'),
        limit: z.number().int().min(1).max(200).optional().describe('How many at most (default 50).')
      },
      annotations: { readOnlyHint: true }
    },
    async ({ folder, since, until, limit }) => {
      const folders = store.listFolders()
      // Folder, dates and limit go into the SQL: a range older than the most recent meetings also comes
      // back. The dates are whole days in the Mac's time zone.
      const meetings = store.listMeetings(undefined, {
        folderId: folder === undefined ? undefined : folderOf(folder),
        since: since === undefined ? undefined : dayStart(since),
        until: until === undefined ? undefined : dayStart(until, 1) - 1,
        limit: limit ?? 50
      })
      return text(meetings.length > 0 ? meetings.map((meeting) => meetingLine(meeting, folders)).join('\n') : 'No meetings.')
    }
  )

  server.registerTool(
    'search_meetings',
    {
      title: 'Search the meetings',
      description:
        'Searches for a term (ignoring accents) in the transcript, the title and the notes. Returns the meetings with the matching excerpt, the match in brackets.',
      inputSchema: {
        query: z.string().min(1).describe('Words to search for, in the language of the meetings; all of them must appear.'),
        folder: folderParam.optional()
      },
      annotations: { readOnlyHint: true }
    },
    async ({ query, folder }) => {
      const folders = store.listFolders()
      const meetings = store.listMeetings(query, { folderId: folder === undefined ? undefined : folderOf(folder) })
      return text(
        meetings.length > 0
          ? meetings.map((meeting) => `${meetingLine(meeting, folders)}\n  excerpt: ${meeting.match ?? ''}`).join('\n')
          : `Nothing found for "${query}".`
      )
    }
  )

  server.registerTool(
    'get_meeting',
    {
      title: 'One Marola meeting',
      description:
        'A whole meeting: summary, decisions and next steps, its tasks with id and status, the notes the person took and the full transcript ("[mm:ss] Person: speech").',
      inputSchema: {
        id: z.number().int().describe('Meeting id (from list_meetings, search_meetings or list_tasks).'),
        transcript: z.boolean().optional().describe('Include the full transcript (default true).')
      },
      annotations: { readOnlyHint: true }
    },
    async ({ id, transcript }) => {
      const meeting = store.getMeeting(id)
      const folders = store.listFolders()
      const folder = folders.find((item) => item.id === meeting.folderId)
      const suggested = folders.find((item) => item.id === meeting.suggestedFolderId)
      const tasks = store.listTasks({ meetingId: id, status: 'all' })
      const lines = [
        `Meeting [${meeting.id}] · ${dateTime(meeting.startedAt)} · folder: ${folder ? `[${folder.id}] ${folder.name}` : 'no folder'}${suggested ? ` (suggested by the summary: [${suggested.id}] ${suggested.name})` : ''}`,
        '',
        meetingMarkdown(meeting).trim()
      ]
      if (tasks.length > 0) {
        lines.push('', '## Tasks of this meeting (status in Marola)', '', ...tasks.map((task) => taskLine(task)))
      }
      if (meeting.myNotes.trim()) lines.push('', '## Notes taken during the meeting', '', meeting.myNotes.trim())
      if (transcript !== false) {
        lines.push(
          '',
          '## Transcript',
          '',
          meeting.segments.length > 0 ? aiTranscriptText(meeting.segments, meeting.speakerNames) : '_No speech transcribed._'
        )
      }
      return text(lines.join('\n'))
    }
  )

  server.registerTool(
    'list_tasks',
    {
      title: 'Marola tasks',
      description:
        'Tasks from the meetings, grouped by folder and, inside it, by due date (overdue, this week, later, no due date). Each one with id, owner, due date and the meeting it came from.',
      inputSchema: {
        folder: folderParam.optional(),
        kind: z
          .enum(['mine', 'follow', 'triage'])
          .optional()
          .describe('mine: the person\'s own; follow: someone else\'s, to follow up on; triage: no owner, to sort. Without it, all.'),
        status: z.enum(['open', 'done', 'dropped', 'all']).optional().describe('open (default), done, dropped or all.')
      },
      annotations: { readOnlyHint: true }
    },
    async ({ folder, kind, status }) => {
      const now = Date.now()
      const tasks = store.listTasks({
        folderId: folder === undefined ? undefined : folderOf(folder),
        kind,
        status: status ?? 'open'
      })
      const header = `Today: ${today(now)}. ${tasks.length === 1 ? '1 task' : `${tasks.length} tasks`}${kind ? ` in ${kindLabel(kind)}` : ''}.`
      const lines = [header]
      for (const group of groupTasks(tasks, store.listFolders(), now)) {
        lines.push('', `## ${group.folderId === null ? 'No folder' : `[${group.folderId}] ${group.name}`}`)
        for (const bucket of group.buckets) {
          lines.push('', `### ${bucket.label}`, ...bucket.tasks.map((task) => taskLine(task, !kind)))
        }
      }
      return text(lines.join('\n'))
    }
  )

  server.registerTool(
    'update_task',
    {
      title: 'Change a task',
      description:
        'Marks a task as done, dropped or open again, or changes its list, owner, due date or text. Changing the owner without the list works out the list from the owner ("You" goes to mine).',
      inputSchema: {
        id: z.number().int().describe('Task id (the number after #).'),
        status: z.enum(['open', 'done', 'dropped']).optional(),
        kind: z.enum(['mine', 'follow', 'triage']).optional(),
        owner: z.string().nullable().optional().describe('Owner; "You" for the owner of Marola.'),
        dueDate: dueParam.optional(),
        text: z.string().min(1).max(500).optional()
      },
      annotations: { destructiveHint: false, idempotentHint: true }
    },
    async ({ id, ...changes }) => {
      // The same rules as the screen (owner up to 120 characters, text that is not just spaces).
      const task = store.updateTask(id, cleanTaskChanges(changes))
      return text(`Task updated:\n${taskLine(task, true)}`)
    }
  )

  server.registerTool(
    'create_task',
    {
      title: 'Create a task',
      description: 'Creates a task linked to a meeting (it stays in the meeting\'s folder) or a standalone one in a folder (or without a folder).',
      inputSchema: {
        text: z.string().min(1).max(500),
        kind: z.enum(['mine', 'follow', 'triage']).describe('mine: the person\'s own; follow: someone else\'s (give the owner); triage: no owner yet.'),
        owner: z.string().nullable().optional(),
        dueDate: dueParam.optional(),
        meetingId: z.number().int().optional().describe('Meeting the task comes from.'),
        folder: folderParam.optional().describe('Folder, for a task without a meeting.')
      },
      annotations: { destructiveHint: false }
    },
    async ({ text: taskText, kind, owner, dueDate, meetingId, folder }) => {
      if (meetingId !== undefined) store.getMeeting(meetingId)
      const task = store.createTask({
        text: taskText,
        kind,
        owner: owner ?? (kind === 'mine' ? 'You' : null),
        dueDate: dueDate ?? null,
        meetingId: meetingId ?? null,
        folderId: meetingId === undefined && folder !== undefined ? folderOf(folder) : null
      })
      return text(`Task created:\n${taskLine(task, true)}`)
    }
  )

  server.registerTool(
    'move_meeting',
    {
      title: 'Move a meeting to a folder',
      description: 'Puts a meeting in a folder (its tasks go along) or takes it out of the folder ("no folder").',
      inputSchema: { meetingId: z.number().int(), folder: folderParam },
      annotations: { destructiveHint: false, idempotentHint: true }
    },
    async ({ meetingId, folder }) => {
      const meeting = store.getMeeting(meetingId)
      const folderId = folderOf(folder)
      store.setFolder(meetingId, folderId)
      const name = store.listFolders().find((item) => item.id === folderId)?.name
      return text(
        `"${meeting.notes?.title ?? meeting.title ?? 'Untitled meeting'}" ${name ? `is now in the folder ${name}` : 'is no longer in a folder'}.`
      )
    }
  )

  return server
}

function text(value: string): { content: { type: 'text'; text: string }[] } {
  return { content: [{ type: 'text', text: value }] }
}

function fold(value: string): string {
  return value.normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase()
}

// Midnight (in the Mac's time zone) of the day 'YYYY-MM-DD', plus `plus` days.
function dayStart(day: string, plus = 0): number {
  const [year, month, date] = day.split('-').map(Number)
  return new Date(year, month - 1, date + plus).getTime()
}

// "Monday, 2026-10-26".
function today(ms: number): string {
  return `${new Date(ms).toLocaleDateString('en', { weekday: 'long' })}, ${localDate(ms)}`
}

// "2026-10-26 15:00", in the Mac's time zone.
function dateTime(ms: number): string {
  const date = new Date(ms)
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${localDate(ms)} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function meetingLine(meeting: MeetingSummary, folders: Folder[]): string {
  const folder = folders.find((item) => item.id === meeting.folderId)
  const suggested = folders.find((item) => item.id === meeting.suggestedFolderId)
  return [
    `- [${meeting.id}] ${dateTime(meeting.startedAt)} · ${meeting.title ?? 'Untitled meeting'}`,
    `folder: ${folder?.name ?? 'no folder'}${suggested ? ` (suggested: ${suggested.name})` : ''}`,
    meeting.participants && `participants: ${meeting.participants}`,
    meeting.hasNotes ? 'with summary' : 'no summary'
  ]
    .filter(Boolean)
    .join(' · ')
}

// "- [#12] Text · owner Bruno · due 2026-10-28 (said "by Wednesday") · meeting [6] Title, 2026-10-23".
function taskLine(task: Task, withKind = false): string {
  const parts = [
    `- [#${task.id}] ${task.text}`,
    withKind && kindLabel(task.kind).toLowerCase(),
    task.status !== 'open' && task.status,
    task.owner && `owner ${displayOwner(task.owner)}`,
    task.dueDate
      ? `due ${task.dueDate}${task.dueText ? ` (said "${task.dueText}")` : ''}`
      : task.dueText && `due date said "${task.dueText}"`,
    task.meetingId !== null
      ? `meeting [${task.meetingId}] ${task.meetingTitle ?? 'untitled'}${task.meetingStartedAt ? `, ${localDate(task.meetingStartedAt)}` : ''}`
      : 'created by hand'
  ]
  return parts.filter(Boolean).join(' · ')
}

// Where Electron keeps the data of the apps.
function appData(): string {
  if (process.platform === 'win32') return process.env.APPDATA ?? path.join(os.homedir(), 'AppData', 'Roaming')
  return path.join(os.homedir(), 'Library', 'Application Support')
}

function dataFile(): string {
  const dir = process.env.MAROLA_DATA_DIR ?? path.join(appData(), 'marola')
  return path.join(dir, 'marola.db')
}

async function main(): Promise<void> {
  const file = dataFile()
  // Does not create an empty database in the wrong place: the database is the app's.
  if (!existsSync(file)) throw new Error(`Marola database not found at ${file}. Open Marola once.`)
  const store = new MeetingStore(file)
  const transport = new StdioServerTransport()
  transport.onclose = () => store.close()
  await createServer(store).connect(transport)
}

main().catch((error: unknown) => {
  console.error(`[marola-mcp] ${error instanceof Error ? error.message : String(error)}`)
  process.exit(1)
})
