// The package does not publish types. Only what Marola uses is declared here, following
// node_modules/sherpa-onnx-node/{types,non-streaming-asr,vad}.js (v1.13.8).
declare module 'sherpa-onnx-node' {
  export interface Waveform {
    samples: Float32Array
    sampleRate: number
  }

  export interface OfflineRecognizerConfig {
    featConfig?: { sampleRate?: number }
    modelConfig: {
      transducer?: { encoder: string; decoder: string; joiner: string }
      tokens: string
      modelType?: string
      // With modelingUnit 'bpe' and bpeVocab, the hotwords go as plain words.
      modelingUnit?: string
      bpeVocab?: string
      numThreads?: number
      provider?: string
      debug?: boolean | number
    }
    decodingMethod?: string
    maxActivePaths?: number
    hotwordsScore?: number
  }

  export interface OfflineRecognizerResult {
    text: string
  }

  export class OfflineStream {
    acceptWaveform(obj: Waveform): void
  }

  export class OfflineRecognizer {
    constructor(config: OfflineRecognizerConfig)
    createStream(hotwords?: string): OfflineStream
    decode(stream: OfflineStream): void
    getResult(stream: OfflineStream): OfflineRecognizerResult
  }

  export interface VadConfig {
    sileroVad: {
      model: string
      threshold?: number
      minSilenceDuration?: number
      minSpeechDuration?: number
      maxSpeechDuration?: number
      windowSize?: number
    }
    sampleRate?: number
    numThreads?: number
    provider?: string
    debug?: boolean | number
  }

  export interface SpeechSegment {
    // Index of the first sample of the segment, counted from the start of the stream.
    start: number
    samples: Float32Array
  }

  export class Vad {
    constructor(config: VadConfig, bufferSizeInSeconds: number)
    acceptWaveform(samples: Float32Array): void
    isEmpty(): boolean
    // Whether there is speech in progress now (takes ~minSpeechDuration to become true).
    isDetected(): boolean
    front(enableExternalBuffer?: boolean): SpeechSegment
    pop(): void
    flush(): void
  }

  const sherpa: {
    OfflineRecognizer: typeof OfflineRecognizer
    Vad: typeof Vad
  }
  export default sherpa
}
