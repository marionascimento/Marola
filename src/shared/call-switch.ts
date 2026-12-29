// Call switch during the recording: leaving a call and joining the next one releases and takes the
// microphone within seconds, which looks the same as the first call coming back. The tiles from
// before and after tell whether it is the same call.

import { callLinkKey, normalizeText, samePerson } from './calls'
import { meetTitle, type MeetSample, type MeetSnapshot } from './meet'

// Teams screens that only appear in a call, followed by its name: the join screen (the audio test
// opens the microphone) and the compact call floating over another screen. Outside them the title
// is that of the open screen, such as a chat, even with the call tiles visible. Compared after
// normalizeText. The Portuguese names were seen in Teams; the English ones are the likely titles
// and are unverified.
const TEAMS_CALL_SCREENS = [
  'ingresso na reuniao',
  'modo de exibicao compacto da reuniao',
  'meeting join',
  'meeting compact view'
]
// Who was on the call before it released the microphone: the tiles from this long before.
const PEOPLE_BEFORE_SEC = 120

export interface CallIdentity {
  // Room code in the address (Meet and Zoom; the Teams tab has none).
  key: string | null
  // Call name from the tab title.
  name: string | null
  people: string[]
}

export interface CallVerdict {
  verdict: 'same' | 'different' | 'unknown'
  reason: string
}

// Call name in the title of the Teams tab, only on a call screen: "(4) Chat | Meeting join |
// Roadmap | Microsoft Teams" is "Roadmap". The name may contain bars ("Platform Governance | Weekly
// Sync").
export function teamsCallName(title: string | null | undefined): string | null {
  const parts = (title ?? '').split(' | ').map((part) => part.trim())
  if (parts.at(-1) !== 'Microsoft Teams') return null
  const screen = parts.findIndex((part) => TEAMS_CALL_SCREENS.includes(normalizeText(part)))
  if (screen < 0) return null
  return parts.slice(screen + 1, -1).join(' | ') || null
}

export function callIdentity(snapshot: MeetSnapshot): CallIdentity {
  // The Meet tab title is "Meet - <name>"; the title of any other page is not a call name.
  const meet = /^Meet\s*[-–—]/.test(snapshot.title ?? '') ? meetTitle(snapshot.title) : null
  return {
    key: callLinkKey(snapshot.url),
    name: teamsCallName(snapshot.title) ?? meet,
    people: snapshot.participants.map((participant) => participant.name)
  }
}

// The call from before (the samples until it released the microphone, at `leftSec`) and the current
// one (the samples after). Without a link, name or tiles on both sides, there is no way to tell.
// The reason only goes to the log.
export function compareCalls(samples: readonly MeetSample[], leftSec: number): CallVerdict {
  // Before: everyone who was on the call in the last minutes (the compact Teams call only shows who
  // is speaking). After: only those on the latest screen (the tiles of the previous call may still
  // show right after it releases the microphone).
  const a = merge(
    samples.filter((sample) => sample.atSec < leftSec),
    leftSec - PEOPLE_BEFORE_SEC
  )
  const b = merge(
    samples.filter((sample) => sample.atSec >= leftSec),
    null
  )
  if (a.key && b.key) {
    return a.key === b.key ? { verdict: 'same', reason: 'same link' } : { verdict: 'different', reason: 'another link' }
  }
  if (a.name && b.name) {
    return normalizeText(a.name) === normalizeText(b.name)
      ? { verdict: 'same', reason: `same call, "${b.name}"` }
      : { verdict: 'different', reason: `from "${a.name}" to "${b.name}"` }
  }
  if (a.people.length > 0 && b.people.length > 0) {
    return b.people.some((p) => a.people.some((q) => samePerson(p, q)))
      ? { verdict: 'same', reason: 'the same people' }
      : { verdict: 'different', reason: `other people: ${b.people.join(', ')}` }
  }
  return { verdict: 'unknown', reason: 'no call tiles' }
}

// The latest identity in the samples: the last link and the last name. People are everyone since
// `peopleSince` or, with null, only those in the last sample with tiles.
function merge(samples: readonly MeetSample[], peopleSince: number | null): CallIdentity {
  const merged: CallIdentity = { key: null, name: null, people: [] }
  for (const { atSec, snapshot } of samples) {
    if (!snapshot) continue
    const identity = callIdentity(snapshot)
    merged.key = identity.key ?? merged.key
    merged.name = identity.name ?? merged.name
    if (peopleSince === null) {
      if (identity.people.length > 0) merged.people = identity.people
    } else if (atSec >= peopleSince) {
      for (const name of identity.people) if (!merged.people.includes(name)) merged.people.push(name)
    }
  }
  return merged
}
