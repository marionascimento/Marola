import { t } from './i18n'
import { aiSpeakerLabel, speakerLabel } from './speakers'
import type { StoredSegment } from './types'

// The transcript to copy, in the language of the app: "[mm:ss] Person: what they said", in order of
// time. "You" is the microphone; the system audio carries the participant found by diarization.
export function transcriptText(segments: StoredSegment[], speakerNames: Record<string, string> = {}): string {
  return lines(segments, (s) => (s.channel === 'mic' ? t('You') : speakerLabel(s.speaker, speakerNames)))
}

// The transcript as the AI gets it: the same format, always with the English labels the prompts explain.
export function aiTranscriptText(segments: StoredSegment[], speakerNames: Record<string, string> = {}): string {
  return lines(segments, (s) => (s.channel === 'mic' ? 'You' : aiSpeakerLabel(s.speaker, speakerNames)))
}

function lines(segments: StoredSegment[], who: (segment: StoredSegment) => string): string {
  return [...segments]
    .sort((a, b) => a.startSec - b.startSec)
    .map((s) => `[${clock(s.startSec)}] ${who(s)}: ${s.text}`)
    .join('\n')
}

function clock(sec: number): string {
  const m = Math.floor(sec / 60)
  const s = Math.floor(sec % 60)
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}
