// Google Meet or Teams tiles in the browser, read during the recording (native/desktop,
// marola-meet-speakers): who is on the call and who is speaking. They give names to the voices in
// the system audio.

import { samePerson } from './calls'

export interface MeetParticipant {
  name: string
  speaking: boolean
}

export interface MeetSnapshot {
  // Tab title ("Meet - Team daily").
  title: string | null
  // Address of the call page (with the room code), to find the event with the same link.
  url?: string | null
  // The other participants; the person is left out (they are the microphone).
  participants: MeetParticipant[]
}

// The tiles at a moment of the meeting (seconds on its timeline); null when the Meet tab was no
// longer in front or was closed.
export interface MeetSample {
  atSec: number
  snapshot: MeetSnapshot | null
}

interface SystemSegment {
  id: number
  startSec: number
  endSec: number
  speaker?: string | null
}

// A sample is valid until the next one; the last, for this much longer.
const LAST_SAMPLE_SEC = 1
// A name needs at least this much speech in common with the voice to be given to it.
const MIN_VOTE_SEC = 1

// Call title from the tab title: "Meet - Team daily" becomes "Team daily". The room code ("Meet -
// abc-defg-hij") and the home page ("Google Meet") are not titles.
export function meetTitle(pageTitle: string | null | undefined): string | null {
  const title = (pageTitle ?? '').replace(/^Meet\s*[-–—]\s*/, '').trim()
  if (!title || /^(google )?meet$/i.test(title) || /^[a-z]{3}-[a-z]{4}-[a-z]{3}$/.test(title)) return null
  return title
}

// Teams may show the person's own tile like the others, with the directory name ("Ana Lima de
// Souza"). It is removed by the name of the Mac account ("Ana Souza"), which must have a first and
// last name: a first name alone would remove anyone on the call who shares it.
export function withoutSelf(snapshot: MeetSnapshot, ownName: string): MeetSnapshot {
  if (ownName.trim().split(/\s+/).length < 2) return snapshot
  return { ...snapshot, participants: snapshot.participants.filter((p) => !samePerson(p.name, ownName)) }
}

// Who was on the call, in order of appearance.
export function meetParticipants(samples: readonly MeetSample[]): string[] {
  const names: string[] = []
  for (const { snapshot } of samples) {
    for (const { name } of snapshot?.participants ?? []) if (!names.includes(name)) names.push(name)
  }
  return names
}

// Seconds of speech of each name in Meet within a segment.
function votes(segment: SystemSegment, samples: readonly MeetSample[]): Map<string, number> {
  const result = new Map<string, number>()
  samples.forEach(({ atSec, snapshot }, index) => {
    const until = samples[index + 1]?.atSec ?? atSec + LAST_SAMPLE_SEC
    const shared = Math.min(segment.endSec, until) - Math.max(segment.startSec, atSec)
    if (shared <= 0 || !snapshot) return
    for (const { name, speaking } of snapshot.participants) {
      if (speaking) result.set(name, (result.get(name) ?? 0) + shared)
    }
  })
  return result
}

function winner(tally: Map<string, number>): string | null {
  const total = [...tally.values()].reduce((sum, seconds) => sum + seconds, 0)
  let best: string | null = null
  for (const [name, seconds] of tally) if (best === null || seconds > tally.get(best)!) best = name
  if (best === null) return null
  const seconds = tally.get(best)!
  return seconds >= MIN_VOTE_SEC && seconds > total / 2 ? best : null
}

function add(into: Map<string, number>, from: Map<string, number>): void {
  for (const [name, seconds] of from) into.set(name, (into.get(name) ?? 0) + seconds)
}

// Name of each participant numbered by diarization: each system audio segment votes for whoever had
// the speaking indicator on in Meet, by time in common, and the name with more than half of the
// voice's votes wins. In a two-person call (a single other participant throughout), every voice is
// theirs.
export function speakerNamesFromMeet(
  segments: readonly SystemSegment[],
  samples: readonly MeetSample[]
): Record<string, string> {
  const people = meetParticipants(samples)
  const tallies = new Map<string, Map<string, number>>()
  for (const segment of segments) {
    if (!segment.speaker) continue
    const tally = tallies.get(segment.speaker) ?? new Map<string, number>()
    add(tally, votes(segment, samples))
    tallies.set(segment.speaker, tally)
  }
  const names: Record<string, string> = {}
  for (const [speaker, tally] of tallies) {
    const name = people.length === 1 ? people[0] : winner(tally)
    if (name) names[speaker] = name
  }
  return names
}

// Without diarization: each system segment goes to whoever was speaking in Meet during it, and each
// name becomes a numbered participant, in the order they first speak (starting at `first`, in a
// continued meeting).
export function speakersFromMeet(
  segments: readonly SystemSegment[],
  samples: readonly MeetSample[],
  first = 1
): { speakers: Map<number, string>; names: Record<string, string> } {
  const people = meetParticipants(samples)
  const numbers = new Map<string, string>()
  const speakers = new Map<number, string>()
  for (const segment of [...segments].sort((a, b) => a.startSec - b.startSec)) {
    const name = people.length === 1 ? people[0] : winner(votes(segment, samples))
    if (!name) continue
    if (!numbers.has(name)) numbers.set(name, String(numbers.size + first))
    speakers.set(segment.id, numbers.get(name)!)
  }
  return { speakers, names: Object.fromEntries([...numbers].map(([name, number]) => [number, name])) }
}
