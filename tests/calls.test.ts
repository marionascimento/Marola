import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  attendedEvents,
  callEvent,
  callLinkKey,
  currentEvent,
  eventParticipants,
  isCallApp,
  personName,
  rankCallEvents,
  samePerson,
  startingEvents
} from '../src/shared/calls'
import { setLocale } from '../src/shared/i18n'
import type { CalendarEvent } from '../src/shared/types'

const app = (bundleId: string) => ({ bundleId, name: bundleId, pid: 1 })

test('dictation and Siri do not count as a call; FaceTime, Safari and other apps do', () => {
  assert.equal(isCallApp(app('com.apple.CoreSpeech')), false)
  assert.equal(isCallApp(app('com.apple.assistantd')), false)
  assert.equal(isCallApp(app('com.apple.FaceTime')), true)
  assert.equal(isCallApp(app('com.apple.WebKit.GPU')), true)
  assert.equal(isCallApp(app('com.google.Chrome')), true)
  assert.equal(isCallApp(app('us.zoom.xos')), true)
})

const minute = 60_000
const event = (id: string, start: number, end: number, extra: Partial<CalendarEvent> = {}): CalendarEvent => ({
  id,
  title: id,
  start,
  end,
  calendar: 'Work',
  callLink: null,
  attendees: [
    { name: 'Diego', email: 'd@x', me: true },
    { name: 'Ana', email: 'a@x', me: false }
  ],
  ...extra
})

test('current event: the one happening or starting within 10 minutes, latest first', () => {
  const now = 100 * minute
  const events = [event('old', 30 * minute, 60 * minute), event('long', 50 * minute, 200 * minute), event('daily', 95 * minute, 110 * minute)]
  assert.equal(currentEvent(events, now)?.id, 'daily')
  assert.equal(currentEvent([event('soon', 108 * minute, 120 * minute)], now)?.id, 'soon')
  assert.equal(currentEvent([event('later', 115 * minute, 120 * minute)], now), null)
})

test('event suggested for the call: in progress or within 90 s, started up to 15 minutes ago', () => {
  const at = (h: number, m: number, s = 0): number => (h * 60 + m) * minute + s * 1000
  // A call outside the calendar, a few minutes before an unrelated event.
  assert.equal(callEvent([event('alignment', at(17, 0), at(18, 0))], at(16, 55, 46)), null)
  // In the menu bar the person sees the name of the event when choosing: the 10 minutes apply there.
  assert.equal(currentEvent([event('alignment', at(17, 0), at(18, 0))], at(16, 55, 46))?.id, 'alignment')
  // An event that started more than 15 minutes ago.
  assert.equal(callEvent([event('daily', at(14, 0), at(15, 0))], at(14, 16, 49)), null)
  // An event about to start.
  assert.equal(callEvent([event('architecture', at(14, 45), at(15, 0))], at(14, 44, 21))?.id, 'architecture')
  // Recording started before the meeting: the suggestion shows up 90 s before it starts.
  const early = event('daily', at(10, 0), at(10, 15))
  assert.equal(callEvent([early], at(9, 55), at(9, 55)), null)
  assert.equal(callEvent([early], at(9, 58, 40), at(9, 55))?.id, 'daily')
  // A meeting that starts in the middle of another recording is not it.
  assert.equal(callEvent([event('other', at(15, 0), at(16, 0))], at(14, 59), at(14, 30)), null)
})

test('start alert only for meetings, once, in the first minute', () => {
  const now = 100 * minute
  const alone = event('focus', now - 1000, now + minute, { attendees: [{ name: 'Diego', email: 'd@x', me: true }] })
  const withLink = event('call', now - 1000, now + minute, { attendees: [], callLink: 'https://meet.google.com/x' })
  const late = event('late', now - 2 * minute, now + minute)
  const daily = event('daily', now - 1000, now + minute)
  assert.deepEqual(
    startingEvents([alone, withLink, late, daily], now, new Set()).map((e) => e.id),
    ['call', 'daily']
  )
  assert.deepEqual(startingEvents([daily], now, new Set(['daily'])), [])
  assert.equal(eventParticipants(daily), 'Ana')
})

test('declined events and Outlook\'s "Following:" are left out; "Last, First" becomes "First Last"', () => {
  const now = 120 * minute
  const followed = event('Seguindo: Acme <> Globex | Daily', 105 * minute, 135 * minute, {
    declined: true,
    attendees: [{ name: 'Lima, Bruno', email: 'bl@x', me: false }]
  })
  const outlook = event('Seguindo: Migração de redes', 110 * minute, 130 * minute)
  const english = event('Following: Network migration', 111 * minute, 130 * minute)
  const declined = event('Declined', 112 * minute, 130 * minute, { declined: true })
  const accepted = event('Alignment', 100 * minute, 130 * minute)
  const kept = attendedEvents([followed, outlook, english, declined, accepted])
  assert.deepEqual(kept.map((e) => e.id), ['Alignment'])
  assert.equal(currentEvent(kept, now)?.id, 'Alignment')
  assert.equal(personName('Lima, Bruno'), 'Bruno Lima')
  assert.equal(personName('Diego Dias Ferreira Rocha'), 'Diego Dias Ferreira Rocha')
  assert.equal(personName('A, B, C'), 'A B C')
})

test('events at the same time: all in progress, most likely first, with the reason', () => {
  const at = (h: number, m: number): number => (h * 60 + m) * minute
  const guests = (...names: string[]) => [
    { name: 'Diego', email: 'd@x', me: true },
    ...names.map((name) => ({ name, email: `${name.split(' ')[0].toLowerCase()}@x`, me: false }))
  ]
  const program = event('program', at(11, 30), at(13, 0), { attendees: guests('Eddy Costa', 'Flo Gomes') })
  const daily = event('daily', at(12, 30), at(12, 45), { attendees: guests('Ana Souza', 'Reed Novak') })
  const review = event('review', at(12, 30), at(14, 0), {
    attendees: guests('Luciana de Oliveira', 'Bruno Rocha Ferreira de Lima', 'Carla Dias da Silva'),
    callLink: 'https://teams.microsoft.com/l/meetup-join/19%3ameeting_ABC123%40thread.v2/0?context=x'
  })
  const events = [program, daily, review]
  const now = at(12, 35)
  const startedAt = at(12, 33)

  // Nothing from the call: the two that started along with the recording first, the program last.
  const plain = rankCallEvents(events, { now, startedAt })
  assert.deepEqual(plain.map((r) => r.event.id), ['daily', 'review', 'program'])
  assert.deepEqual(plain.map((r) => r.likely), [true, true, false])
  assert.equal(plain[0].reason, 'started with the recording')
  const time = (locale: string, hour: 'numeric' | '2-digit'): string =>
    new Date(at(11, 30)).toLocaleTimeString(locale, { hour, minute: '2-digit' })
  assert.equal(plain[2].reason, `in progress since ${time('en', 'numeric')}`)

  // The reasons follow the language of the interface.
  setLocale('pt-BR')
  try {
    const portuguese = rankCallEvents(events, { now, startedAt })
    assert.equal(portuguese[0].reason, 'começou junto com a gravação')
    assert.equal(portuguese[2].reason, `em andamento desde ${time('pt-BR', '2-digit')}`)
  } finally {
    setLocale('en')
  }

  // People from the call among the guests of the review: it moves ahead.
  const people = rankCallEvents(events, {
    now,
    startedAt,
    call: { url: null, title: null, participants: ['Bruno Lima', 'Carla Dias', 'Visitor'] }
  })
  assert.equal(people[0].event.id, 'review')
  assert.equal(people[0].reason, '2 of 3 people on the call invited')

  // The call link beats everything, including for the program, which started before the recording.
  const linked = rankCallEvents([daily, review, { ...program, callLink: 'https://meet.google.com/abc-defg-hij' }], {
    now,
    startedAt,
    call: { url: 'https://meet.google.com/abc-defg-hij?authuser=0', title: null, participants: ['Ana Souza'] }
  })
  assert.equal(linked[0].event.id, 'program')
  assert.equal(linked[0].reason, 'from the call link')
  assert.equal(linked[1].event.id, 'daily')
  assert.equal(linked[1].reason, '1 of 1 person on the call invited')

  // Tab title equal to the event's.
  const titled = rankCallEvents(events, { now, startedAt, call: { url: null, title: 'PROGRAM', participants: [] } })
  assert.equal(titled[0].event.id, 'program')
  assert.equal(titled[0].reason, 'from the call title')

  // Teams in Chrome: the address does not identify the meeting, but the tab title does.
  const teamsTab = '(6) Calendar | Revisão de arquitetura - Portal - (Priority work) | Microsoft Teams'
  const teams = rankCallEvents(
    [daily, { ...review, title: 'Revisão de arquitetura - Portal - (Priority work)' }, program],
    { now, startedAt, call: { url: 'https://teams.cloud.microsoft/', title: teamsTab, participants: [] } }
  )
  assert.equal(teams[0].event.id, 'review')
  assert.equal(teams[0].reason, 'from the call title')
  // A short title must be equal; with two contained, the longer one wins.
  const short = event('Daily', at(12, 30), at(12, 45))
  const long = event('Daily | Architecture', at(12, 0), at(13, 0))
  const both = rankCallEvents([short, long], { now, startedAt, call: { url: null, title: 'Calendar | Daily | Architecture | Microsoft Teams', participants: [] } })
  assert.deepEqual(both.map((r) => [r.event.id, r.reason]), [
    ['Daily | Architecture', 'from the call title'],
    ['Daily', 'started with the recording']
  ])

  // An event yet to start (more than 90 s away) is left out; so is one that already ended.
  assert.deepEqual(rankCallEvents([event('later', at(13, 0), at(14, 0)), event('before', at(11, 0), at(12, 0))], { now }), [])
})

test('call link: Meet code, Teams thread and Zoom number', () => {
  assert.equal(callLinkKey('https://meet.google.com/abc-defg-hij'), 'meet:abc-defg-hij')
  assert.equal(callLinkKey('https://meet.google.com/ABC-defg-hij?authuser=1'), 'meet:abc-defg-hij')
  assert.equal(
    callLinkKey('https://teams.microsoft.com/l/meetup-join/19%3ameeting_AbC1-DeF2%40thread.v2/0?context=%7b%7d'),
    'teams:19:meeting_abc1-def2@thread.v2'
  )
  assert.equal(
    callLinkKey('https://teams.microsoft.com/v2/?meetingjoin=true#/l/meetup-join/19:meeting_AbC1-DeF2@thread.v2/0'),
    'teams:19:meeting_abc1-def2@thread.v2'
  )
  assert.equal(callLinkKey('https://acme.zoom.us/j/81234567890?pwd=x'), 'zoom:81234567890')
  assert.equal(callLinkKey('https://teams.microsoft.com/v2/'), null)
  assert.equal(callLinkKey('https://meet.google.com/landing'), null)
  assert.equal(callLinkKey(null), null)
  assert.equal(callLinkKey('https://x.com/%E0%A4%A'), null)
})

test('the same person in the tile and in the invitation', () => {
  assert.ok(samePerson('Bruno Lima', 'Bruno Rocha Ferreira de Lima'))
  assert.ok(samePerson('Flávia Costa (Acme)', 'Flavia Costa'))
  assert.ok(samePerson('ana.souza@acme.example', 'Ana Souza'))
  assert.ok(samePerson('Eddy', 'Eddy Souza'))
  assert.ok(samePerson('Lima, Bruno', 'Bruno Lima'))
  assert.ok(!samePerson('Bruno Lima', 'Bruno Silva'))
  assert.ok(!samePerson('Ana', 'Mariana'))
  assert.ok(!samePerson('', 'Ana'))
})
