import path from 'node:path'
import sherpa, { type Vad } from 'sherpa-onnx-node'
import type { AsrEngine, EngineOptions } from './engine'
import { SILERO_VAD_FILE } from './models'
import type { PartialSegment, Transcriber, TranscriptSegment } from './types'

const SAMPLE_RATE = 16000
// Silero VAD processes fixed windows of 512 samples at 16 kHz.
const VAD_WINDOW = 512
// The VAD cuts at short pauses, which are always word boundaries. The pieces are grouped until a long pause
// (minSilenceSec) or the maximum size, and the group is transcribed at once, with the original audio between
// the pieces.
const VAD_CUT_SILENCE_SEC = 0.5
// Extra audio before and after each group: without it the VAD cut off the start of words.
const PADDING_SEC = 0.2
// The VAD's isDetected() only says "speech" again ~0.3 s after speech resumes (minSpeechDuration + one
// window). Before closing a group, wait for the minimum pause plus this delay; otherwise pauses of 0.7 to 1.0
// s would close the group early.
const DETECTION_LAG_SEC = 0.4
// While someone speaks, the stretch still open (since the last piece closed by the VAD) is transcribed again
// every PARTIAL_INTERVAL_SEC of audio. Long stretches and slow engines (sherpa, on the CPU) space it out: at
// least 1/PARTIAL_LENGTH_DIVISOR of the stretch length and PARTIAL_COST_FACTOR times the duration of the last
// decoding. Counted in audio, which follows the clock when live but not in the benchmark.
const PARTIAL_INTERVAL_SEC = 1
const PARTIAL_LENGTH_DIVISOR = 6
const PARTIAL_COST_FACTOR = 10
// Speech shorter than this does not become partial text yet.
const PARTIAL_MIN_SEC = 0.6

export interface TranscriberOptions extends EngineOptions {
  // Pause that closes a segment. Shorter pauses stay inside it, so the model transcribes the whole sentence
  // with context.
  minSilenceSec?: number
  // Maximum size of a segment, so text shows up regularly even when someone speaks for a long time without a
  // long pause. The cut falls on a short pause.
  maxSpeechSec?: number
}

// Transcriber of one channel: Silero VAD (from sherpa-onnx, on the CPU, cheap) to find speech and the engine
// (Parakeet Ultra or sherpa) to turn each segment into text. Several channels can share the same engine; each
// has its own VAD.
export function createVadTranscriber(options: TranscriberOptions, engine: AsrEngine): Transcriber {
  // 1.0 s measured better than 0.5 s on recorded dictations.
  const minSilenceSec = options.minSilenceSec ?? 1.0
  const maxSpeechSec = options.maxSpeechSec ?? 20
  const vad = new sherpa.Vad(
    {
      sileroVad: {
        model: path.join(options.modelsDir, SILERO_VAD_FILE),
        threshold: 0.5,
        minSilenceDuration: Math.min(VAD_CUT_SILENCE_SEC, minSilenceSec),
        minSpeechDuration: 0.25,
        maxSpeechDuration: maxSpeechSec,
        windowSize: VAD_WINDOW
      },
      sampleRate: SAMPLE_RATE,
      numThreads: 1,
      provider: 'cpu',
      debug: false
    },
    60
  )
  return new VadTranscriber(engine, vad, minSilenceSec, maxSpeechSec)
}

// Group of speech pieces, in absolute sample indexes from the start of the stream.
interface Group {
  start: number
  end: number
  pieces: number
}

class VadTranscriber implements Transcriber {
  readonly sampleRate = SAMPLE_RATE
  private readonly joinGap: number
  private readonly closeAfter: number
  private readonly maxGroup: number
  private readonly padding = Math.round(PADDING_SEC * SAMPLE_RATE)
  // Leftover that did not complete a VAD window; goes in with the next accept().
  private pending = new Float32Array(0)
  // How many samples were already given to the VAD.
  private fed = 0
  private readonly history = new AudioHistory()
  // Speech pieces already closed by the VAD, waiting for a long pause.
  private group: Group | null = null
  // Where the speech the VAD has not closed into a piece yet began (estimated: the VAD only notices speech a
  // little after it starts). null when nobody is speaking.
  private speechSince: number | null = null
  // Partial text in two parts: the pieces already closed in the open group, each transcribed once, and the
  // stretch still open, transcribed again from time to time. They go away when the whole group is
  // transcribed.
  private closedText = ''
  private liveText = ''
  private liveStart = 0
  // Sample (fed) of the last decoding of the open stretch and how long it took.
  private lastLiveAt = -Infinity
  private lastLiveSec = 0
  // Pieces the VAD has delivered, to know when a new one arrives.
  private piecesSeen = 0

  constructor(
    private readonly engine: AsrEngine,
    private readonly vad: Vad,
    minSilenceSec: number,
    maxSpeechSec: number
  ) {
    this.joinGap = Math.round(minSilenceSec * SAMPLE_RATE)
    this.closeAfter = this.joinGap + Math.round(DETECTION_LAG_SEC * SAMPLE_RATE)
    this.maxGroup = Math.round(maxSpeechSec * SAMPLE_RATE)
  }

  async accept(samples: Float32Array): Promise<TranscriptSegment[]> {
    this.history.append(samples)
    const buffer = concat(this.pending, samples)
    let offset = 0
    for (; offset + VAD_WINDOW <= buffer.length; offset += VAD_WINDOW) {
      this.vad.acceptWaveform(buffer.slice(offset, offset + VAD_WINDOW))
    }
    this.fed += offset
    this.pending = buffer.slice(offset)
    const speaking = this.vad.isDetected()
    if (!speaking) this.speechSince = null
    else this.speechSince ??= Math.max(0, this.fed - Math.round(DETECTION_LAG_SEC * SAMPLE_RATE))

    const piecesBefore = this.piecesSeen
    const segments = await this.collect()
    // Close the group when the pause after it exceeds minSilenceSec with no new speech.
    if (this.group && !speaking && this.fed - this.group.end >= this.closeAfter) {
      segments.push(...(await this.decodeGroup()))
    }
    if (!speaking) this.liveText = ''
    // A piece that has just closed already updated the partial text; the stretch that stays open is redone at
    // the interval.
    await this.refreshLive(this.piecesSeen !== piecesBefore)
    // With no open group, the next piece can start up to maxGroup before the end, because the VAD only
    // delivers a piece after it ends.
    this.history.dropBefore((this.group?.start ?? this.fed - this.maxGroup - this.joinGap) - this.padding)
    return segments
  }

  async flush(): Promise<TranscriptSegment[]> {
    if (this.pending.length > 0) {
      this.vad.acceptWaveform(this.pending)
      this.fed += this.pending.length
      this.pending = new Float32Array(0)
    }
    this.vad.flush()
    const segments = await this.collect()
    segments.push(...(await this.decodeGroup()))
    this.liveText = ''
    this.speechSince = null
    return segments
  }

  partial(): PartialSegment | null {
    const text = [this.closedText, this.liveText].filter(Boolean).join(' ')
    if (text.length === 0) return null
    return { startSec: (this.group?.start ?? this.liveStart) / SAMPLE_RATE, text }
  }

  // Transcribes again the stretch of speech still open, from its start until now. `fresh`: a piece has just
  // closed, and what stays open starts from zero.
  private async refreshLive(fresh: boolean): Promise<void> {
    const start = this.speechSince
    if (start === null) return
    const length = (this.fed - start) / SAMPLE_RATE
    if (length < PARTIAL_MIN_SEC) return
    const interval = Math.max(PARTIAL_INTERVAL_SEC, length / PARTIAL_LENGTH_DIVISOR, PARTIAL_COST_FACTOR * this.lastLiveSec)
    if (!fresh && (this.fed - this.lastLiveAt) / SAMPLE_RATE < interval) return
    this.lastLiveAt = this.fed
    const began = performance.now()
    const text = await this.engine.decode(this.audio(start, this.fed))
    this.lastLiveSec = (performance.now() - began) / 1000
    // Silence or noise the VAD took for speech: the previous text stays.
    if (text.length > 0) {
      this.liveText = text
      this.liveStart = start
    }
  }

  // The engine belongs to the worker and serves both channels; the worker closes it.
  close(): void {}

  // Reads the pieces the VAD closed and joins them to the open group, transcribing the group when the pause
  // before the next piece is long or the group would become too big.
  private async collect(): Promise<TranscriptSegment[]> {
    const segments: TranscriptSegment[] = []
    while (!this.vad.isEmpty()) {
      // `false` copies the samples into JS memory. Electron does not accept external buffers coming from the
      // addon.
      const piece = this.vad.front(false)
      this.vad.pop()
      this.piecesSeen++
      const start = piece.start
      const end = piece.start + piece.samples.length
      // The open stretch became this piece; if speech goes on (cut by the maximum size), the next open
      // stretch starts where it ended.
      this.liveText = ''
      if (this.speechSince !== null) this.speechSince = Math.max(this.speechSince, end)
      if (this.group && (start - this.group.end >= this.joinGap || end - this.group.start > this.maxGroup)) {
        segments.push(...(await this.decodeGroup()))
      }
      if (this.group) {
        this.group.end = end
        this.group.pieces++
      } else {
        this.group = { start, end, pieces: 1 }
      }
      const text = await this.engine.decode(this.audio(start, end))
      if (text.length > 0) this.closedText = this.closedText ? `${this.closedText} ${text}` : text
    }
    return segments
  }

  private async decodeGroup(): Promise<TranscriptSegment[]> {
    const group = this.group
    if (!group) return []
    this.group = null
    const audio = this.audio(group.start, group.end)
    // With a single piece, the audio is the same that already became partial text.
    let text = group.pieces === 1 ? this.closedText : await this.engine.decode(audio)
    this.closedText = ''
    if (this.engine.recheck) text = await this.engine.recheck(text, audio)
    if (text.length === 0) return []
    return [{ startSec: group.start / SAMPLE_RATE, endSec: group.end / SAMPLE_RATE, text }]
  }

  private audio(start: number, end: number): Float32Array {
    return this.history.slice(start - this.padding, end + this.padding)
  }
}

// Keeps the recent audio in chunks, addressed by absolute sample index, to cut out the groups without copying
// the whole buffer on every accept().
class AudioHistory {
  private chunks: Float32Array[] = []
  // Absolute index of the first sample of chunks[0].
  private start = 0

  append(samples: Float32Array): void {
    this.chunks.push(samples)
  }

  dropBefore(index: number): void {
    while (this.chunks.length > 0 && this.start + this.chunks[0].length <= index) {
      this.start += this.chunks[0].length
      this.chunks.shift()
    }
  }

  // Copies [from, to), limited to what is still kept.
  slice(from: number, to: number): Float32Array {
    const begin = Math.max(from, this.start)
    const out = new Float32Array(Math.max(0, to - begin))
    let position = this.start
    let written = 0
    for (const chunk of this.chunks) {
      const chunkEnd = position + chunk.length
      if (chunkEnd > begin && position < to) {
        const part = chunk.subarray(Math.max(0, begin - position), Math.min(chunk.length, to - position))
        out.set(part, written)
        written += part.length
      }
      position = chunkEnd
      if (position >= to) break
    }
    return out.subarray(0, written)
  }
}

function concat(a: Float32Array, b: Float32Array): Float32Array {
  if (a.length === 0) return b
  const out = new Float32Array(a.length + b.length)
  out.set(a)
  out.set(b, a.length)
  return out
}
