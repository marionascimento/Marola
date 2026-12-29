import { normalizeText, samePerson } from './calls'
import { t } from './i18n'
import type { CalendarEvent, EventOrigin } from './types'

// Folder of the meeting chosen from its context during the recording. The person changes it in the
// picker when it is wrong, and the change teaches the next ones.

// What is known about the meeting: the calendar event (account and guest domains) and who is on the
// call.
export interface FolderContext {
  // Calendar account the event came from ("Acme", "Personal Google").
  account: string | null
  // Email domains of the event, the person's own first (eventDomains).
  domains: string[]
  title: string
  participants: string[]
}

// A meeting that is already in a folder.
export interface FolderHistoryItem {
  folderId: number
  title: string | null
  participants: string | null
  account: string | null
  domains: string[]
}

export interface FolderChoice {
  folderId: number
  // Why this folder ("from the Acme calendar account"), localized for the UI.
  reason: string
}

// How many recent meetings of the same account or domain decide the learned folder.
const RECENT = 10
// Minimum number of people on the call who were already in the meetings of a folder to choose by
// them.
const MIN_PEOPLE = 2

// Email domains of the event: the person's own first (it tells which company the meeting belongs
// to, even with more guests from outside), then the others by number of guests.
export function eventDomains(event: CalendarEvent): string[] {
  const domain = (email: string): string | null => (email.includes('@') ? email.split('@').pop()!.toLowerCase() : null)
  const mine = event.attendees.filter((person) => person.me).map((person) => domain(person.email))
  const counts = new Map<string, number>()
  for (const person of event.attendees) {
    const value = domain(person.email)
    if (!person.me && value) counts.set(value, (counts.get(value) ?? 0) + 1)
  }
  const others = [...counts].sort((a, b) => b[1] - a[1]).map(([value]) => value)
  return [...new Set([...mine, ...others].filter((value): value is string => value !== null))]
}

// Order: what the person already did (the latest meetings of the same account or domain were in a
// folder; the same title of a recurring event), then the account or domain name equal to the
// folder's, and last the people on the call who were already in the meetings of a folder.
export function folderFor(
  context: FolderContext,
  folders: readonly { id: number; name: string }[],
  history: readonly FolderHistoryItem[]
): FolderChoice | null {
  const exists = new Set(folders.map((folder) => folder.id))
  const known = history.filter((item) => exists.has(item.folderId))
  const account = normalizeText(context.account ?? '')
  const domain = context.domains[0] ?? null

  if (account) {
    const folderId = recentMajority(known.filter((item) => normalizeText(item.account ?? '') === account))
    if (folderId !== null) {
      const reason = t('like the latest meetings from the {account} account', { account: context.account ?? '' })
      return { folderId, reason }
    }
  }
  if (domain) {
    const folderId = recentMajority(known.filter((item) => item.domains[0] === domain))
    if (folderId !== null) return { folderId, reason: t('like the latest meetings with {domain}', { domain }) }
  }
  const title = normalizeText(context.title)
  if (title.length > 3) {
    const same = known.find((item) => normalizeText(item.title ?? '') === title)
    if (same) return { folderId: same.folderId, reason: t('like the last meeting with this title') }
  }
  if (account) {
    const folderId = onlyOne(folders.filter((folder) => nameMatches(folder.name, account.split(' '))))
    if (folderId !== null) {
      return { folderId, reason: t('from the {account} calendar account', { account: context.account ?? '' }) }
    }
  }
  for (const value of context.domains) {
    // "acme.com.br" → "acme"; the rest (com, br, pt) says nothing.
    const labels = value.split('.').slice(0, -1).filter((label) => !['com', 'org', 'gov', 'net', 'co'].includes(label))
    const folderId = onlyOne(folders.filter((folder) => nameMatches(folder.name, labels)))
    if (folderId !== null) return { folderId, reason: t('from the domain {domain}', { domain: value }) }
  }
  return byPeople(context.participants, known)
}

// The folder of most of the latest meetings.
function recentMajority(items: readonly FolderHistoryItem[]): number | null {
  const recent = items.slice(0, RECENT)
  const counts = new Map<number, number>()
  for (const item of recent) counts.set(item.folderId, (counts.get(item.folderId) ?? 0) + 1)
  const [best] = [...counts].sort((a, b) => b[1] - a[1])
  return best && best[1] > recent.length / 2 ? best[0] : null
}

function onlyOne(folders: readonly { id: number }[]): number | null {
  return folders.length === 1 ? folders[0].id : null
}

// The folder name matches the words of the account or domain: equal to one of them ("Personal
// Google" and Personal), to all of them together ("Blue Harbor" and "blueharbor") or to the
// initials ("Blue Harbor" and BH).
function nameMatches(folderName: string, words: readonly string[]): boolean {
  const name = normalizeText(folderName)
  const parts = words.map(normalizeText).filter(Boolean)
  if (!name || parts.length === 0) return false
  const compact = name.replace(/ /g, '')
  return (
    parts.includes(name) ||
    parts.includes(compact) ||
    parts.join('') === compact ||
    (parts.length > 1 && parts.map((part) => part[0]).join('') === compact)
  )
}

// Without an event: the folder where most people on the call have been (at least MIN_PEOPLE and
// more than in the other folders).
function byPeople(names: readonly string[], history: readonly FolderHistoryItem[]): FolderChoice | null {
  if (names.length < MIN_PEOPLE) return null
  const counts = new Map<number, number>()
  for (const folderId of new Set(history.map((item) => item.folderId))) {
    const people = history
      .filter((item) => item.folderId === folderId)
      .flatMap((item) => (item.participants ?? '').split(','))
      .map((name) => name.trim())
      .filter(Boolean)
    counts.set(folderId, names.filter((name) => people.some((person) => samePerson(name, person))).length)
  }
  const [best, second] = [...counts].sort((a, b) => b[1] - a[1])
  if (!best || best[1] < MIN_PEOPLE || best[1] === second?.[1]) return null
  return { folderId: best[0], reason: t('{count} people on the call were in meetings in this folder', { count: best[1] }) }
}

// What to store in the meeting about an event.
export function eventOrigin(event: CalendarEvent): EventOrigin {
  return { account: event.account || null, domains: eventDomains(event) }
}
