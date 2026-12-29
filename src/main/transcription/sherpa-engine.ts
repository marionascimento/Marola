import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import sherpa, { type OfflineRecognizer } from 'sherpa-onnx-node'
import type { AsrEngine } from './engine'
import { EnglishSlipDetector } from './language'
import { BPE_VOCAB_FILE, PARAKEET_DIR, PT_FALLBACK_DIR } from './models'

const SAMPLE_RATE = 16000

export interface SherpaEngineOptions {
  modelsDir: string
  // Folder of the NeMo transducer model inside modelsDir (default: Parakeet V3).
  model?: string
  numThreads?: number
  // Redo with the Portuguese-only model the segments of a Portuguese meeting where Parakeet slipped into
  // English, when that model is in modelsDir. Default: on.
  portugueseFallback?: boolean
  // Terms and names the model should prefer ("pull request", "Eddy"). With them, decoding becomes beam
  // search; without them it stays greedy, which makes fewer mistakes when there is no vocabulary to favor.
  hotwords?: string[]
}

// Parakeet V3 int8 through sherpa-onnx, on the CPU. Uses only sherpa's synchronous API: the asynchronous
// variants (createAsync, decodeAsync) crash Electron with SIGABRT if the app closes with an operation in
// progress. That is why it runs in the utilityProcess (worker.ts), where blocking does not freeze the
// interface. The model takes ~1.2 GB; the meeting channels share the same engine.
export function createSherpaEngine(options: SherpaEngineOptions): AsrEngine {
  const fallbackDir = path.join(options.modelsDir, PT_FALLBACK_DIR)
  const useFallback =
    (options.portugueseFallback ?? true) &&
    options.model === undefined &&
    existsSync(path.join(fallbackDir, 'tokens.txt'))
  const mainDir = path.join(options.modelsDir, options.model ?? PARAKEET_DIR)
  const hotwords = cleanHotwords(options.hotwords ?? [])
  const bpeVocab = hotwords.length > 0 ? ensureBpeVocab(mainDir) : null
  return new SherpaEngine(
    createNemoRecognizer(mainDir, options.numThreads, bpeVocab),
    useFallback ? createNemoRecognizer(fallbackDir, options.numThreads, null) : null,
    bpeVocab ? hotwords.join('/') : null
  )
}

class SherpaEngine implements AsrEngine {
  readonly name = 'sherpa'
  private readonly slips = new EnglishSlipDetector()

  constructor(
    private readonly main: OfflineRecognizer,
    private readonly fallback: OfflineRecognizer | null,
    // Hotwords in sherpa's format ("pull request/Eddy"), or null without vocabulary.
    private readonly hotwords: string | null
  ) {}

  async decode(samples: Float32Array): Promise<string> {
    return run(this.main, samples, this.hotwords)
  }

  // In a Portuguese meeting Parakeet sometimes slips into English, and the Portuguese-only model redoes the
  // segment. It makes more mistakes overall, so it only steps in for these cases; a meeting held in English
  // is left alone.
  async recheck(text: string, samples: Float32Array): Promise<string> {
    if (!this.fallback || !this.slips.check(text)) return text
    // Hotwords only in Parakeet: the fallback model has another vocabulary.
    return run(this.fallback, samples, null) || text
  }

  // The native objects are released by the GC; there is nothing to close here.
  close(): void {}
}

function run(recognizer: OfflineRecognizer, samples: Float32Array, hotwords: string | null): string {
  const stream = hotwords ? recognizer.createStream(hotwords) : recognizer.createStream()
  stream.acceptWaveform({ sampleRate: SAMPLE_RATE, samples })
  recognizer.decode(stream)
  return recognizer.getResult(stream).text.trim()
}

function createNemoRecognizer(modelDir: string, numThreads = 2, bpeVocab: string | null): OfflineRecognizer {
  const beam = bpeVocab
    ? { decodingMethod: 'modified_beam_search', maxActivePaths: 4, hotwordsScore: 2.0 }
    : { decodingMethod: 'greedy_search' }
  return new sherpa.OfflineRecognizer({
    ...beam,
    // sherpa reads the feature dimension from the metadata of the NeMo model.
    featConfig: { sampleRate: SAMPLE_RATE },
    modelConfig: {
      transducer: {
        encoder: path.join(modelDir, 'encoder.int8.onnx'),
        decoder: path.join(modelDir, 'decoder.int8.onnx'),
        joiner: path.join(modelDir, 'joiner.int8.onnx')
      },
      tokens: path.join(modelDir, 'tokens.txt'),
      ...(bpeVocab ? { modelingUnit: 'bpe', bpeVocab } : {}),
      modelType: 'nemo_transducer',
      numThreads,
      provider: 'cpu',
      debug: false
    }
  })
}

// "/" and ":" have a meaning in sherpa's hotword syntax; the rest goes through as is.
function cleanHotwords(terms: string[]): string[] {
  const seen = new Set<string>()
  return terms
    .map((term) => term.replace(/[/:]/g, ' ').replace(/\s+/g, ' ').trim())
    .filter((term) => term.length > 0 && !seen.has(term.toLowerCase()) && seen.add(term.toLowerCase()))
    .slice(0, 200)
}

// sherpa needs a bpe.vocab ("piece<TAB>score") to split the hotwords into pieces. The Parakeet V3 package
// only brings tokens.txt; in SentencePiece BPE the pieces come in merge order, so the position works as the
// score. If the file cannot be written, the meeting goes on without hotwords.
function ensureBpeVocab(modelDir: string): string | null {
  const file = path.join(modelDir, BPE_VOCAB_FILE)
  if (existsSync(file)) return file
  try {
    const lines = readFileSync(path.join(modelDir, 'tokens.txt'), 'utf8')
      .split('\n')
      .map((line) => line.split(' '))
      .filter((parts) => parts.length === 2)
      .map(([piece, id]) => `${piece}\t${-Number(id)}`)
    writeFileSync(file, lines.join('\n') + '\n')
    return file
  } catch {
    return null
  }
}
