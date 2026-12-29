import { formatTime } from './format-time'
import { t, tn } from './i18n'
import type { CalendarEvent, MicApp } from './types'

// Apple apps that use the microphone without being a call (dictation, Siri, Voice Control) are left
// out; FaceTime and Safari are not (a page's microphone opens in a WebKit process).
const APPLE_CALL_APPS = ['com.apple.FaceTime', 'com.apple.Safari', 'com.apple.WebKit']

export function isCallApp(app: MicApp): boolean {
  if (!app.bundleId.startsWith('com.apple.')) return true
  return APPLE_CALL_APPS.some((prefix) => app.bundleId.startsWith(prefix))
}

// Event the recorded call may be: in progress or starting within 90 s, and started at most 15
// minutes away from the start of the recording (a meeting that begins in the middle of another
// recording is not it). It is only a suggestion on the recording screen: the call never takes the
// title and guests by itself, because an event at the same time is often another meeting.
const CALL_EARLY_MS = 90_000
const CALL_LATE_MS = 15 * 60_000

export function callEvent(events: readonly CalendarEvent[], now: number, startedAt = now): CalendarEvent | null {
  const candidates = events.filter((event) => isCallCandidate(event, now, startedAt))
  return candidates.sort((a, b) => b.start - a.start)[0] ?? null
}

function isRunning(event: CalendarEvent, now: number): boolean {
  return event.start - CALL_EARLY_MS <= now && now < event.end
}

function isCallCandidate(event: CalendarEvent, now: number, startedAt: number): boolean {
  return isRunning(event, now) && event.start >= startedAt - CALL_LATE_MS && event.start <= startedAt + CALL_LATE_MS
}

// What the tile reader saw in the call: page address, meeting title (without the room code) and the
// other participants.
export interface CallInfo {
  url: string | null
  title: string | null
  participants: string[]
}

export interface RankedEvent {
  event: CalendarEvent
  // Why it is in this position ("from the call link"), localized for the UI.
  reason: string | null
  // There is evidence that it is the call (link, title, participants or the time of the recording):
  // only these open the "On your calendar now" banner by themselves.
  likely: boolean
}

// Events happening now, most likely first, for the person to choose which meeting they are in.
// Nothing is applied automatically. Order: call link equal to the one in the invitation, tab title
// equal to the event's, most people from the call among the guests, started along with the
// recording and, last, the others in progress. In a tie, the one that started last.
export function rankCallEvents(
  events: readonly CalendarEvent[],
  { now, startedAt = now, call = null }: { now: number; startedAt?: number; call?: CallInfo | null }
): RankedEvent[] {
  const running = events.filter((event) => isRunning(event, now))
  const linkKey = callLinkKey(call?.url)
  const callTitle = normalizeText(call?.title ?? '')
  const people = call?.participants ?? []
  const guests = (event: CalendarEvent): number =>
    people.filter((name) => event.attendees.some((person) => !person.me && samePerson(name, person.name))).length
  const matches = new Map(running.map((event) => [event.id, guests(event)]))
  const sorted = [...matches.values()].sort((a, b) => b - a)
  // Participants only count when one event has more people from the call than all the others.
  const bestGuests = sorted[0] > 0 && sorted[0] > (sorted[1] ?? 0) ? sorted[0] : null
  const ranked = running.map((event) => {
    const count = matches.get(event.id)!
    const titled = titleMatches(callTitle, normalizeText(event.title))
    const evidence: [number, string][] = [
      [linkKey !== null && callLinkKey(event.callLink) === linkKey ? 4 : 0, t('from the call link')],
      [titled ? 3 : 0, t('from the call title')],
      [
        count === bestGuests ? 2 : 0,
        tn(
          people.length,
          '{matched} of {count} person on the call invited',
          '{matched} of {count} people on the call invited',
          { matched: count }
        )
      ],
      [isCallCandidate(event, now, startedAt) ? 1 : 0, t('started with the recording')]
    ]
    const [score, reason] = evidence.find(([value]) => value > 0) ?? [0, t('in progress since {time}', { time: formatTime(event.start) })]
    // With two titles in the tab ("Daily" and "Daily | Architecture"), the longer one is right.
    return { event, reason, likely: score > 0, score, count, titleLength: titled ? event.title.length : 0 }
  })
  return ranked
    .sort(
      (a, b) =>
        b.score - a.score || b.titleLength - a.titleLength || b.count - a.count || b.event.start - a.event.start
    )
    .map(({ event, reason, likely }) => ({ event, reason, likely }))
}

// Call title equal to the event's or, in a tab title with more in it ("(6) Calendar | Architecture
// review | Microsoft Teams"), containing the whole event title. Short titles ("Daily") must be
// equal.
function titleMatches(callTitle: string, eventTitle: string): boolean {
  if (!callTitle || !eventTitle) return false
  return callTitle === eventTitle || (eventTitle.length >= 8 && ` ${callTitle} `.includes(` ${eventTitle} `))
}

// What identifies the room in a call link: the Meet code, the Teams meeting thread or the Zoom
// number. This makes the address of the call tab comparable with the link in the invitation.
export function callLinkKey(link: string | null | undefined): string | null {
  if (!link) return null
  let text = link
  try {
    text = decodeURIComponent(link)
  } catch {
    // link with a stray %: compare it as is
  }
  const meet = /meet\.google\.com\/([a-z]{3}-[a-z]{4}-[a-z]{3})\b/i.exec(text)
  if (meet) return `meet:${meet[1].toLowerCase()}`
  const teams = /(19:meeting_[\w-]+@thread\.v2)/i.exec(text)
  if (teams) return `teams:${teams[1].toLowerCase()}`
  const zoom = /zoom(?:gov)?\.(?:us|com)\/(?:j|my|wc\/join)\/(\d{9,11})/i.exec(text)
  if (zoom) return `zoom:${zoom[1]}`
  return null
}

// Text for comparison: no accents, no case, only letters and numbers separated by spaces.
export function normalizeText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

const NAME_PARTICLES = new Set(['da', 'de', 'do', 'das', 'dos', 'e'])

// Words of a name, without what is in parentheses ("Ana (Acme)"), without particles ("da",
// "de"...), and with an email turned into a name ("ana.souza@acme.example" becomes "ana souza").
function nameWords(name: string): string[] {
  const local = name.includes('@') ? name.split('@')[0] : name
  return normalizeText(personName(local.replace(/\([^)]*\)/g, ' ')))
    .split(' ')
    .filter((word) => word && !NAME_PARTICLES.has(word))
}

// The same person in two places (call tile and invitation, or two meetings): equal names, or the
// same first name with the rest of the shorter name contained in the longer one ("Bruno Lima" and
// "Bruno Rocha Ferreira de Lima"). A single name ("Eddy") must be the first name of the other.
export function samePerson(a: string, b: string): boolean {
  const [short, long] = [nameWords(a), nameWords(b)].sort((x, y) => x.length - y.length)
  if (short.length === 0 || short[0] !== long[0]) return false
  return short.slice(1).every((word) => long.includes(word))
}

// Calendar event happening now (or starting within 10 minutes), for "Record: <event>" in the menu
// bar, where the person sees the name when choosing. With two at the same time, the one that
// started last.
export function currentEvent(events: CalendarEvent[], now: number, earlyMs = 10 * 60_000): CalendarEvent | null {
  const running = events.filter((event) => event.start - earlyMs <= now && now < event.end)
  return running.sort((a, b) => b.start - a.start)[0] ?? null
}

// Only events that look like a meeting trigger the start alert: with a call link or another person.
function isMeetingEvent(event: CalendarEvent): boolean {
  return event.callLink !== null || event.attendees.some((person) => !person.me)
}

// Events that started in the last minute and have not been announced yet.
export function startingEvents(events: CalendarEvent[], now: number, notified: ReadonlySet<string>): CalendarEvent[] {
  return events.filter(
    (event) => isMeetingEvent(event) && !notified.has(event.id) && event.start <= now && now - event.start < 60_000
  )
}

// Events the person takes part in: without the declined ones, including those Outlook marks as
// "Following:" ("Seguindo:" in Portuguese). A followed event can overlap a call and would lend it
// the wrong title and guests.
export function attendedEvents(events: readonly CalendarEvent[]): CalendarEvent[] {
  return events
    .filter((event) => !event.declined && !/^(seguindo|following)\s*:/i.test(event.title))
    .map((event) => ({ ...event, attendees: event.attendees.map((p) => ({ ...p, name: personName(p.name) })) }))
}

// Exchange sends some names as "Last, First"; in the comma-separated list of participants, the
// person would become two.
export function personName(name: string): string {
  const parts = name.split(',').map((part) => part.trim()).filter(Boolean)
  return parts.length === 2 ? `${parts[1]} ${parts[0]}` : parts.join(' ')
}

// Meeting participants from the guests, without the owner of the calendar.
export function eventParticipants(event: CalendarEvent): string {
  return event.attendees
    .filter((person) => !person.me)
    .map((person) => person.name)
    .join(', ')
}
