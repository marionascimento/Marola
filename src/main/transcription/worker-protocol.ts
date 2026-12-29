import type { Locale } from '../../shared/i18n'
import type { EngineName } from './engine'
import type { PartialSegment, TranscriptSegment } from './types'
import type { TranscriberOptions } from './vad-transcriber'

// Each channel ("mic" and "system", for example) has its own VAD inside the worker; the transcription engine
// is loaded only once and shared.
export type WorkerRequest =
  | { id: number; type: 'init'; options: TranscriberOptions; locale: Locale }
  | { id: number; type: 'accept'; channel: string; samples: Float32Array }
  | { id: number; type: 'flush'; channel: string }
  | { id: number; type: 'close'; channel: string }

export type WorkerResponse =
  | {
      id: number
      ok: true
      sampleRate?: number
      engine?: EngineName
      segments?: TranscriptSegment[]
      partial?: PartialSegment | null
    }
  | { id: number; ok: false; error: string }
