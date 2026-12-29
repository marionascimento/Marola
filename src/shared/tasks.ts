import type { Folder } from './folders'
import { getLocale, t } from './i18n'
import type { NewTask, Task, TaskChanges, TaskFilter, TaskKind, TaskStatus } from './types'

// Tasks: which list each one falls into, the due date as a date, and the groups shown on screen (and
// by the MCP server): by folder and, inside it, by due date.

export function taskKinds(): { id: TaskKind; label: string }[] {
  return [
    { id: 'mine', label: t('Mine') },
    { id: 'follow', label: t('Waiting on') },
    { id: 'triage', label: t('To sort') }
  ]
}

export type DueBucket = 'overdue' | 'week' | 'later' | 'none' | 'closed'

export function dueBuckets(): { id: DueBucket; label: string }[] {
  return [
    { id: 'overdue', label: t('Overdue') },
    { id: 'week', label: t('This week') },
    { id: 'later', label: t('Later') },
    { id: 'none', label: t('No due date') },
    { id: 'closed', label: t('Done and dropped') }
  ]
}

// Weekday names in what people say, from Sunday, in English and Portuguese.
const WEEKDAYS = [
  'sunday|domingo',
  'monday|segunda',
  'tuesday|terca',
  'wednesday|quarta',
  'thursday|quinta',
  'friday|sexta',
  'saturday|sabado'
]

// Lowercase and without accents, to compare what the AI or the person wrote.
function fold(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
}

// The owner of the notes is stored as "You" in every language. "Você" is how older notes stored it,
// and an AI writing in Portuguese may still use it.
export function isMe(name: string): boolean {
  return /^(you|voce)$/.test(fold(name.trim()))
}

// The owner as the interface shows it, with "You" and "Participant 1" in the language of the app.
export function displayOwner(owner: string | null): string | null {
  if (owner === null) return null
  return owner
    .replace(/(?<!\p{L})(You|Você)(?!\p{L})/gu, () => t('You'))
    .replace(/(?<!\p{L})Participante? (\d+)/gu, (_match, n: string) => t('Participant {n}', { n }))
}

// Without an owner, the task waits for the person to say whose it is; with "You" in the owner (also
// "Ana and You"), it is theirs; with another owner, they are waiting on someone.
export function taskKind(owner: string | null | undefined): TaskKind {
  if (!owner?.trim()) return 'triage'
  return /\b(you|voce)\b/.test(fold(owner)) ? 'mine' : 'follow'
}

// The same task with different punctuation, accents or case: writing the notes again neither
// duplicates nor loses what the person already marked.
export function sameTask(a: string, b: string): boolean {
  const key = (text: string): string => fold(text).replace(/[^a-z0-9]+/g, ' ').trim()
  return key(a) === key(b)
}

// 'YYYY-MM-DD' in the time zone of the Mac.
export function localDate(ms: number): string {
  const date = new Date(ms)
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

export function plusDays(ms: number, days: number): string {
  const date = new Date(ms)
  date.setHours(12, 0, 0, 0)
  date.setDate(date.getDate() + days)
  return localDate(date.getTime())
}

// The due date as it was said ("by Wednesday", "tomorrow", "next week", "até quarta", "30/10") as a
// date, counted from the day of the meeting. For old notes and when the AI gives no date; null when
// there is no way to know ("at the next weekly"). Numeric dates are day/month, unless only
// month/day makes sense or the app is in English.
export function resolveDue(text: string | null | undefined, from: number): string | null {
  if (!text) return null
  const said = fold(text)
  const weekday = new Date(from).getDay()
  const numeric = /\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2}|\d{4}))?\b/.exec(said)
  if (numeric) {
    const [first, second] = [Number(numeric[1]), Number(numeric[2])]
    const monthFirst = second > 12 || (getLocale() === 'en' && first <= 12)
    const [day, month] = monthFirst ? [second, first] : [first, second]
    const start = new Date(from)
    let year = numeric[3] ? Number(numeric[3].length === 2 ? `20${numeric[3]}` : numeric[3]) : start.getFullYear()
    if (!numeric[3] && new Date(year, month - 1, day, 23) < start) year += 1
    const date = new Date(year, month - 1, day, 12)
    if (date.getMonth() === month - 1 && date.getDate() === day) return localDate(date.getTime())
  }
  if (/depois de amanha|day after tomorrow/.test(said)) return plusDays(from, 2)
  if (/\b(amanha|tomorrow)\b/.test(said)) return plusDays(from, 1)
  if (/\b(hoje|today|tonight)\b/.test(said)) return plusDays(from, 0)
  // Next week: by its Friday.
  if (/\b(semana que vem|proxima semana|next week)\b/.test(said)) return plusDays(from, ((8 - weekday) % 7 || 7) + 4)
  if (/\b(esta|essa|nesta|nessa) semana\b|\bfim da semana\b|\bthis week\b|\bend of (the )?week\b/.test(said)) return plusDays(from, Math.max(0, 5 - weekday))
  for (const [index, names] of WEEKDAYS.entries()) {
    // The next day with that name after the meeting ("by Wednesday" said on a Wednesday is the next one).
    if (new RegExp(`\\b(${names})\\b`).test(said)) return plusDays(from, (index - weekday + 7) % 7 || 7)
  }
  return null
}

// Which due date group the task shows in; the week runs until Sunday.
export function dueBucket(task: Pick<Task, 'dueDate' | 'status'>, now: number): DueBucket {
  if (task.status !== 'open') return 'closed'
  if (!task.dueDate) return 'none'
  if (task.dueDate < localDate(now)) return 'overdue'
  return task.dueDate <= plusDays(now, (7 - new Date(now).getDay()) % 7) ? 'week' : 'later'
}

// "10/28" or "28/10", depending on the language; the year only shows when it is not the current one.
export function dueLabel(dueDate: string, now: number): string {
  const [year, month, day] = dueDate.split('-')
  const label = getLocale() === 'pt-BR' ? `${day}/${month}` : `${month}/${day}`
  return Number(year) === new Date(now).getFullYear() ? label : `${label}/${year}`
}

export interface TaskGroup {
  folderId: number | null
  name: string
  open: number
  buckets: { bucket: DueBucket; label: string; tasks: Task[] }[]
}

// Folders in the order of the sidebar, with "No folder" last; inside each one, the due date groups
// that have tasks, in the order of dueBuckets().
export function groupTasks(tasks: Task[], folders: Pick<Folder, 'id' | 'name'>[], now: number): TaskGroup[] {
  const order: { id: number | null; name: string }[] = [...folders, { id: null, name: t('No folder') }]
  return order
    .map((folder) => {
      const inFolder = tasks.filter((task) => (task.folderId ?? null) === folder.id)
      return {
        folderId: folder.id,
        name: folder.name,
        open: inFolder.filter((task) => task.status === 'open').length,
        buckets: dueBuckets().map(({ id, label }) => ({
          bucket: id,
          label,
          tasks: inFolder.filter((task) => dueBucket(task, now) === id)
        })).filter((bucket) => bucket.tasks.length > 0)
      }
    })
    .filter((group) => group.buckets.length > 0)
}

// The people in an owner: "Ana Souza and Bruno Lima" are two, and "You" is left out ("Ana and You"
// is Ana).
export function ownerPeople(owner: string | null | undefined): string[] {
  if (!owner) return []
  return owner
    .split(/\s*(?:,|;|\/|&|\se\s|\sand\s)\s*/)
    .map((name) => name.trim().replace(/\s+/g, ' '))
    .filter((name) => name && !isMe(name))
}

export interface TaskPerson {
  // The name without accents and in lowercase: what brings together the tasks of the same person.
  key: string
  name: string
}

// The people of each task, by id, to filter by person. The same name with other accents or case is the
// same person. A first name alone ("Ana") becomes the full name ("Ana Souza") when the same folder has
// a single full name starting with it; in another folder it may be another Ana. The name shown is the
// most common spelling.
export function taskPeople(tasks: Task[]): Map<number, TaskPerson[]> {
  const keyOf = (name: string): string => fold(name).replace(/\s+/g, ' ')
  const fullNames = new Map<string, Set<string>>()
  const spellings = new Map<string, Map<string, number>>()
  for (const task of tasks) {
    for (const name of ownerPeople(task.owner)) {
      const key = keyOf(name)
      const counts = spellings.get(key) ?? new Map<string, number>()
      spellings.set(key, counts.set(name, (counts.get(name) ?? 0) + 1))
      if (!key.includes(' ')) continue
      const slot = `${task.folderId}|${key.split(' ')[0]}`
      fullNames.set(slot, (fullNames.get(slot) ?? new Set()).add(key))
    }
  }
  const nameOf = (key: string): string => [...spellings.get(key)!].sort((a, b) => b[1] - a[1])[0][0]
  return new Map(
    tasks.map((task) => {
      const people = new Map<string, TaskPerson>()
      for (const name of ownerPeople(task.owner)) {
        let key = keyOf(name)
        const full = key.includes(' ') ? null : fullNames.get(`${task.folderId}|${key}`)
        if (full?.size === 1) key = [...full][0]
        people.set(key, { key, name: nameOf(key) })
      }
      return [task.id, [...people.values()]]
    })
  )
}

const KINDS: readonly string[] = ['mine', 'follow', 'triage'] satisfies TaskKind[]
const STATUSES: readonly string[] = ['open', 'done', 'dropped'] satisfies TaskStatus[]

// 'YYYY-MM-DD' of a day that exists.
export function isDueDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const [year, month, day] = value.split('-').map(Number)
  const date = new Date(year, month - 1, day, 12)
  return date.getMonth() === month - 1 && date.getDate() === day
}

// What comes from the screen (and from MCP), checked before going to the database.
export function cleanTaskChanges(value: unknown): TaskChanges {
  const { text, owner, kind, dueDate, status } = (value ?? {}) as Record<string, unknown>
  const changes: TaskChanges = {}
  if (text !== undefined) changes.text = cleanText(text)
  if (owner !== undefined) changes.owner = cleanOwner(owner)
  if (kind !== undefined) changes.kind = cleanKind(kind)
  if (dueDate !== undefined) changes.dueDate = cleanDueDate(dueDate)
  if (status !== undefined) {
    if (typeof status !== 'string' || !STATUSES.includes(status)) throw new Error(t('Invalid task status.'))
    changes.status = status as TaskStatus
  }
  return changes
}

export function cleanNewTask(value: unknown): NewTask {
  const { text, owner, kind, dueDate, meetingId, folderId } = (value ?? {}) as Record<string, unknown>
  return {
    text: cleanText(text),
    kind: cleanKind(kind),
    owner: owner === undefined ? null : cleanOwner(owner),
    dueDate: dueDate === undefined ? null : cleanDueDate(dueDate),
    meetingId: cleanId(meetingId),
    folderId: cleanId(folderId)
  }
}

export function cleanTaskFilter(value: unknown): TaskFilter {
  const { folderId, meetingId, kind, status } = (value ?? {}) as Record<string, unknown>
  const filter: TaskFilter = {}
  if (folderId !== undefined) filter.folderId = cleanId(folderId)
  if (meetingId !== undefined && meetingId !== null) filter.meetingId = cleanId(meetingId) ?? undefined
  if (kind !== undefined) filter.kind = cleanKind(kind)
  if (status !== undefined) {
    if (status !== 'all' && (typeof status !== 'string' || !STATUSES.includes(status))) {
      throw new Error(t('Invalid task status.'))
    }
    filter.status = status as TaskFilter['status']
  }
  return filter
}

function cleanText(value: unknown): string {
  const text = typeof value === 'string' ? value.trim() : ''
  if (!text) throw new Error(t('Write the task.'))
  if (text.length > 500) throw new Error(t('A task can have up to 500 characters.'))
  return text
}

function cleanOwner(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, 120) : null
}

function cleanKind(value: unknown): TaskKind {
  if (typeof value !== 'string' || !KINDS.includes(value)) throw new Error(t('Invalid task list.'))
  return value as TaskKind
}

function cleanDueDate(value: unknown): string | null {
  if (value === null || value === '') return null
  if (!isDueDate(value)) throw new Error(t('Invalid due date: use YYYY-MM-DD.'))
  return value
}

function cleanId(value: unknown): number | null {
  if (value === null || value === undefined) return null
  if (typeof value !== 'number' || !Number.isInteger(value)) throw new Error('Invalid id')
  return value
}
