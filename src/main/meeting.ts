import type { AudioChannel, PartialEvent, PartialSegment, SegmentEvent } from '../shared/types'
import type { Transcriber, TranscriptSegment } from './transcription/types'
import type { TranscriptionWorker } from './transcription/worker-client'

const CHANNELS: AudioChannel[] = ['mic', 'system']

// Gap from which a reopened channel gets silence; below it, the difference is just the normal delay of the
// blocks. Above the maximum, only the maximum goes in: a gap of hours (the Mac slept) does not become hours
// of silence to transcribe. The silence goes in pieces so it does not block the transcriber.
const MIN_GAP_SEC = 0.5
const MAX_GAP_SEC = 600
const SILENCE_CHUNK_SEC = 10

export interface MeetingCallbacks {
  onSegment(event: SegmentEvent): void
  onPartial(event: PartialEvent): void
  onError(message: string): void
}

// Meeting in progress: receives the audio of both channels and passes on the transcribed segments as soon as
// they are ready.
export class MeetingSession {
  private readonly inflight = new Set<Promise<void>>()
  private failed = false
  // Each transcriber counts time from its own first block. This offset puts both channels on the same meeting
  // timeline.
  private readonly offsetSec: Partial<Record<AudioChannel, number>> = {}
  // Last partial text sent per channel, to report only changes.
  private readonly lastPartial: Partial<Record<AudioChannel, string>> = {}
  // Samples delivered to the transcriber of each channel, and the reopened channels waiting for their next
  // block.
  private readonly samplesIn: Record<AudioChannel, number> = { mic: 0, system: 0 }
  private readonly resumed = new Set<AudioChannel>()

  private constructor(
    private readonly worker: TranscriptionWorker,
    private readonly channels: Record<AudioChannel, Transcriber>,
    private readonly callbacks: MeetingCallbacks,
    // performance.now() of the click on "Start": the zero of the meeting timeline.
    private readonly startedAt: number
  ) {}

  static create(worker: TranscriptionWorker, callbacks: MeetingCallbacks, startedAt: number): MeetingSession {
    const channels = { mic: worker.channel('mic'), system: worker.channel('system') }
    return new MeetingSession(worker, channels, callbacks, startedAt)
  }

  // Where the channel's time zero falls on the meeting timeline.
  offsetFor(channel: AudioChannel): number {
    return this.offsetSec[channel] ?? 0
  }

  // The channel was opened again (another microphone, the system capturer restarted). Each transcriber counts
  // time by the samples received; with nothing in the gap until the next block, everything after it would
  // land earlier in the meeting. The gap goes in as silence (see accept).
  resume(channel: AudioChannel): void {
    this.resumed.add(channel)
  }

  // `arrivedAt` is when the block arrived (performance.now()); audio that arrives before the session exists
  // is kept and goes in later, with its arrival time. Returns how many samples of silence went in before the
  // block, so the diarization WAV gets the same.
  accept(channel: AudioChannel, samples: Float32Array, arrivedAt = performance.now()): number {
    const rate = this.worker.sampleRate
    // The block covers the samples.length samples before its arrival.
    const blockStartSec = (arrivedAt - this.startedAt) / 1000 - samples.length / rate
    const offset = (this.offsetSec[channel] ??= Math.max(0, blockStartSec))
    let silence = 0
    if (this.resumed.delete(channel)) {
      const gapSec = blockStartSec - (offset + this.samplesIn[channel] / rate)
      if (gapSec >= MIN_GAP_SEC) silence = Math.round(Math.min(gapSec, MAX_GAP_SEC) * rate)
      for (let left = silence; left > 0; left -= SILENCE_CHUNK_SEC * rate) {
        this.feed(channel, new Float32Array(Math.min(left, SILENCE_CHUNK_SEC * rate)))
      }
    }
    this.feed(channel, samples)
    return silence
  }

  private feed(channel: AudioChannel, samples: Float32Array): void {
    this.samplesIn[channel] += samples.length
    this.track(channel, this.channels[channel].accept(samples))
  }

  // Waits for the audio already received to be transcribed, closes the open segments and shuts down the
  // worker.
  async stop(): Promise<void> {
    await Promise.allSettled([...this.inflight])
    for (const channel of CHANNELS) this.track(channel, this.channels[channel].flush())
    await Promise.allSettled([...this.inflight])
    this.worker.close()
  }

  private track(channel: AudioChannel, work: Promise<TranscriptSegment[]>): void {
    const done = work
      .then(
        (segments) => {
          const offset = this.offsetSec[channel] ?? 0
          for (const segment of segments) {
            this.callbacks.onSegment({
              channel,
              segment: { ...segment, startSec: segment.startSec + offset, endSec: segment.endSec + offset }
            })
          }
          this.emitPartial(channel, this.channels[channel].partial(), offset)
        },
        (error: unknown) => {
          // When the worker crashes, all pending calls fail together; report it once.
          if (this.failed) return
          this.failed = true
          this.callbacks.onError(error instanceof Error ? error.message : String(error))
        }
      )
      .finally(() => this.inflight.delete(done))
    this.inflight.add(done)
  }

  private emitPartial(channel: AudioChannel, partial: PartialSegment | null, offset: number): void {
    const key = partial ? `${partial.startSec}:${partial.text}` : ''
    if ((this.lastPartial[channel] ?? '') === key) return
    this.lastPartial[channel] = key
    this.callbacks.onPartial({
      channel,
      partial: partial ? { ...partial, startSec: partial.startSec + offset } : null
    })
  }
}
