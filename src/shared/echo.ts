import type { StoredSegment } from './types'

// Without headphones, the participants' voices come out of the speakers and into the microphone:
// the same text shows up under "You" and "Participants". Chromium's echoCancellation does not help,
// because it only cancels what the app itself plays. Here a microphone segment counts as echo when
// most of its words appear in the system channel in the same time window.

// Time tolerance between the channels: their segments close at different moments.
const WINDOW_SEC = 3
// Fraction of the words of the microphone segment that must be in the system channel.
const MIN_OVERLAP = 0.6

export function isEcho(mic: StoredSegment, system: readonly StoredSegment[]): boolean {
  const micWords = words(mic.text)
  if (micWords.length === 0) return false
  const nearby = new Set(
    system
      .filter((s) => s.endSec >= mic.startSec - WINDOW_SEC && s.startSec <= mic.endSec + WINDOW_SEC)
      .flatMap((s) => words(s.text))
  )
  if (nearby.size === 0) return false
  const shared = micWords.filter((word) => nearby.has(word)).length
  // Short segments ("Great.") only count as echo when they match entirely.
  return micWords.length <= 2 ? shared === micWords.length : shared / micWords.length >= MIN_OVERLAP
}

// Returns the segments without the microphone echoes, in the original order.
export function withoutEchoes<T extends StoredSegment>(segments: readonly T[]): T[] {
  const system = segments.filter((s) => s.channel === 'system')
  return segments.filter((s) => s.channel !== 'mic' || !isEcho(s, system))
}

function words(text: string): string[] {
  return text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean)
}
