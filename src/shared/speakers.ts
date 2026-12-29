import { t } from './i18n'

// Links the segments of the system channel to the speakers found by diarization.

export interface SpeakerTurn {
  // Id from the diarizer ("S1", "S7"...), with no meaning beyond grouping what was said.
  speaker: string
  startSec: number
  endSec: number
}

export interface TimedSegment {
  id: number
  startSec: number
  endSec: number
}

// For each segment, the speaker who talks the most inside it. Speakers become "1", "2"... in the order
// they appear in the meeting, which is how the interface shows them ("Participant 1"). Segments with no
// overlap are left out. In a continued meeting, the numbers start at `first`, after the participants
// of the previous recording.
export function assignSpeakers(segments: readonly TimedSegment[], turns: readonly SpeakerTurn[], first = 1): Map<number, string> {
  const order = new Map<string, string>()
  for (const turn of [...turns].sort((a, b) => a.startSec - b.startSec)) {
    if (!order.has(turn.speaker)) order.set(turn.speaker, String(order.size + first))
  }
  const assigned = new Map<number, string>()
  for (const segment of segments) {
    const overlap = new Map<string, number>()
    for (const turn of turns) {
      const shared = Math.min(segment.endSec, turn.endSec) - Math.max(segment.startSec, turn.startSec)
      if (shared > 0) overlap.set(turn.speaker, (overlap.get(turn.speaker) ?? 0) + shared)
    }
    let best: string | null = null
    for (const [speaker, seconds] of overlap) {
      if (best === null || seconds > (overlap.get(best) ?? 0)) best = speaker
    }
    if (best !== null) assigned.set(segment.id, order.get(best)!)
  }
  return assigned
}

// Name shown for a segment of the system channel, in the language of the app.
export function speakerLabel(speaker: string | null | undefined, names: Record<string, string>): string {
  if (!speaker) return t('Participants')
  return names[speaker]?.trim() || t('Participant {n}', { n: speaker })
}

// The same, as it goes to the AI: always in English, whatever the language of the app.
export function aiSpeakerLabel(speaker: string | null | undefined, names: Record<string, string>): string {
  if (!speaker) return 'Participants'
  return names[speaker]?.trim() || `Participant ${speaker}`
}

// Someone on the call the AI recognized from the conversation (called by name, an introduction).
export interface IdentifiedPerson {
  name: string
  // Their label in the transcript ("Participant 1") when it is certain who they are; null otherwise.
  label: string | null
}

// Adds to the meeting whoever the AI recognized, without overriding what came from the person or the
// calendar: a name only applies to a numbered participant that has none, and the list of participants
// is only filled in when it is empty.
export function mergeIdentified(
  people: readonly IdentifiedPerson[],
  current: { participants: string | null; speakerNames: Record<string, string> }
): { participants: string | null; speakerNames: Record<string, string> } {
  const speakerNames = { ...current.speakerNames }
  for (const person of people) {
    const number = /^Participante? (\d+)$/i.exec(person.label?.trim() ?? '')?.[1]
    if (number && !speakerNames[number]?.trim()) speakerNames[number] = person.name
  }
  // One name per person, ignoring accents and case ("Antônio" and "Antonio"): the first one stays.
  const names = new Map<string, string>()
  for (const { name } of people) {
    const key = name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    if (!names.has(key)) names.set(key, name)
  }
  const participants = current.participants?.trim() ? current.participants : [...names.values()].join(', ') || null
  return { participants, speakerNames }
}
