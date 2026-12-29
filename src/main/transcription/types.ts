import type { PartialSegment, TranscriptSegment } from '../../shared/types'

export type { PartialSegment, TranscriptSegment }

// Transcriber. Takes mono float32 PCM at the `sampleRate` rate, in pieces of any size, and returns the speech
// segments that became complete.
export interface Transcriber {
  readonly sampleRate: number
  // The transcriber keeps the reference: do not change `samples` after handing it over.
  accept(samples: Float32Array): Promise<TranscriptSegment[]>
  // Closes the segment in progress (end of the meeting) and transcribes what is left.
  flush(): Promise<TranscriptSegment[]>
  // Partial text of the speech still in progress, after the last accept().
  partial(): PartialSegment | null
  // Releases the engine. Pending calls fail.
  close(): void
}
