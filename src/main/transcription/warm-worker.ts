import { getLocale } from '../../shared/i18n'
import type { TranscriberOptions } from './vad-transcriber'
import { createTranscriptionWorker, type TranscriptionWorker } from './worker-client'

// What changes the transcription process. With Ultra, hotwords do not count; the locale is the one of its
// error messages.
function keyOf(options: TranscriberOptions): string {
  return JSON.stringify([
    options.engine,
    getLocale(),
    options.modelsDir,
    options.ultraHelper,
    options.engine === 'sherpa' ? (options.hotwords ?? []) : [],
    options.minSilenceSec,
    options.maxSpeechSec
  ])
}

// A transcription process opened before the meeting, so "Start meeting" does not wait for the process to come
// up and the engine to load (0.2 to 2.5 s measured). Idle, it costs ~110 MB: the utilityProcess with the VAD
// (~70 MB) and marola-transcriber (~40 MB, the model stays on the Neural Engine). If the options change
// (engine, sherpa vocabulary), it opens another.
export class WarmWorker {
  private warm: { key: string; worker: Promise<TranscriptionWorker> } | null = null

  prepare(options: TranscriberOptions): void {
    const key = keyOf(options)
    if (this.warm?.key === key) return
    this.discard()
    const entry = { key, worker: createTranscriptionWorker(options) }
    this.warm = entry
    // If it does not open, the meeting tries again on the spot and shows the error.
    entry.worker.catch(() => {
      if (this.warm === entry) this.warm = null
    })
  }

  // The ready process, if it has the same options and is still up; otherwise, a new one.
  async take(options: TranscriberOptions): Promise<TranscriptionWorker> {
    const entry = this.warm
    this.warm = null
    if (entry && entry.key === keyOf(options)) {
      const worker = await entry.worker.catch(() => null)
      if (worker?.alive) return worker
    } else if (entry) {
      closeLater(entry.worker)
    }
    return createTranscriptionWorker(options)
  }

  discard(): void {
    if (this.warm) closeLater(this.warm.worker)
    this.warm = null
  }
}

function closeLater(worker: Promise<TranscriptionWorker>): void {
  worker.then(
    (w) => w.close(),
    () => undefined
  )
}
