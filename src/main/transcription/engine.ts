import type { TranscriptionEngine } from '../../shared/types'
import { createSherpaEngine, type SherpaEngineOptions } from './sherpa-engine'
import { UltraEngine } from './ultra-engine'

// Engine that turns a stretch of audio into text. The VAD, the grouping and the partial text
// (vad-transcriber.ts) do not depend on which engine is underneath.
export type EngineName = TranscriptionEngine

export interface AsrEngine {
  readonly name: EngineName
  // Mono float32 PCM at 16 kHz.
  decode(samples: Float32Array): Promise<string>
  // Optional second pass over the final text of a segment (sherpa redoes in Portuguese the segments of a
  // Portuguese meeting where the model slipped into English).
  recheck?(text: string, samples: Float32Array): Promise<string>
  close(): void
}

export interface EngineOptions extends SherpaEngineOptions {
  // 'ultra': FluidAudio's Parakeet Ultra on the Neural Engine (the app default). 'sherpa': Parakeet V3 int8
  // on the CPU, with hotwords and the Portuguese fallback.
  engine: EngineName
  // Path of marola-transcriber (native/speech); required with 'ultra'.
  ultraHelper?: string
}

export async function createEngine(options: EngineOptions): Promise<AsrEngine> {
  if (options.engine === 'ultra') {
    if (!options.ultraHelper) throw new Error('missing path of marola-transcriber')
    return UltraEngine.start(options.ultraHelper, options.modelsDir)
  }
  return createSherpaEngine(options)
}
