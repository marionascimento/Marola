import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream, existsSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs'
import path from 'node:path'
import readline from 'node:readline'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { t } from '../../shared/i18n'
import type { ModelState, TranscriptionEngine } from '../../shared/types'
import { PARAKEET_MODEL, ULTRA_DIR, ULTRA_FILES, ULTRA_SIZE, VAD_MODEL, type ModelFile } from './model-files'

type Fetch = (url: string, init: { headers: Record<string, string>; signal: AbortSignal }) => Promise<Response>

const partFile = (file: string): string => `${file}.part`
const sizeOf = (file: string): number => statSync(file, { throwIfNoEntry: false })?.size ?? 0

// Downloads one file, going on from where an earlier attempt stopped. The final name only appears once the
// content was checked. `onBytes` gets how much of the file is on disk.
export async function downloadFile(
  model: ModelFile,
  modelsDir: string,
  fetch: Fetch,
  signal: AbortSignal,
  onBytes: (bytes: number) => void
): Promise<void> {
  const file = path.join(modelsDir, model.path)
  const part = partFile(file)
  mkdirSync(path.dirname(file), { recursive: true })
  if (sizeOf(part) > model.size) rmSync(part)
  let bytes = sizeOf(part)
  onBytes(bytes)
  if (bytes < model.size) {
    const response = await fetch(model.url, { headers: bytes > 0 ? { range: `bytes=${bytes}-` } : {}, signal })
    if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`)
    // A server that ignores the range sends the file from the start.
    if (response.status !== 206) bytes = 0
    const count = new Transform({
      transform(chunk: Buffer, _encoding, done) {
        bytes += chunk.length
        onBytes(bytes)
        done(null, chunk)
      }
    })
    await pipeline(
      Readable.fromWeb(response.body as Parameters<typeof Readable.fromWeb>[0]),
      count,
      createWriteStream(part, { flags: bytes > 0 ? 'a' : 'w' }),
      { signal }
    )
  }
  const hash = createHash('sha256')
  await pipeline(createReadStream(part), hash, { signal })
  if (hash.digest('hex') !== model.sha256) {
    // Going on from it would never work.
    rmSync(part)
    throw new Error(t('the file arrived damaged'))
  }
  renameSync(part, file)
}

// marola-transcriber downloads Parakeet Ultra by itself when it starts, says how far it is, compiles it for the
// Neural Engine and, with nothing to transcribe, exits.
function prepareUltra(helper: string, modelsDir: string, signal: AbortSignal, onProgress: (fraction: number) => void, onCompiling: () => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(helper, ['--models-dir', modelsDir], { stdio: ['pipe', 'pipe', 'pipe'], signal })
    let ready = false
    let stderr = ''
    readline.createInterface({ input: child.stdout }).on('line', (line) => {
      try {
        const message = JSON.parse(line) as { event?: string; fraction?: number }
        if (message.event === 'ready') ready = true
        else if (message.event === 'progress' && typeof message.fraction === 'number') onProgress(message.fraction)
        else if (message.event === 'compiling') onCompiling()
      } catch {
        // not for us
      }
    })
    child.stderr.setEncoding('utf8').on('data', (data: string) => (stderr = (stderr + data).slice(-2000)))
    child.stdin.on('error', () => undefined)
    child.stdin.end()
    child.on('error', reject)
    child.on('close', () => {
      const reason = stderr.split('\n').findLast((line) => line.startsWith('marola-transcriber: '))
      if (ready) resolve()
      else reject(new Error(reason?.slice('marola-transcriber: '.length) ?? t('unknown error')))
    })
  })
}

export interface ModelDownloadOptions {
  modelsDir: string
  ultraHelper(): string | null
  fetch: Fetch
  onChange(state: ModelState): void
}

// The transcription models on this computer: whether the ones of an engine are there, and one download at a
// time.
export class ModelDownload {
  private running: { engine: TranscriptionEngine; abort: AbortController; received: number; preparing: boolean } | null = null
  private failure: { engine: TranscriptionEngine; message: string } | null = null
  private lastChange = 0

  constructor(private readonly options: ModelDownloadOptions) {}

  ready(engine: TranscriptionEngine): boolean {
    const files = engine === 'ultra' ? [VAD_MODEL.path, ...ULTRA_FILES] : [VAD_MODEL, ...PARAKEET_MODEL].map((model) => model.path)
    // While Ultra downloads, its files appear one by one.
    return this.running?.engine !== engine && files.every((file) => existsSync(path.join(this.options.modelsDir, file)))
  }

  state(engine: TranscriptionEngine): ModelState {
    const total = totalSize(engine)
    if (this.running?.engine === engine) {
      const { received, preparing } = this.running
      return { engine, status: preparing ? 'preparing' : 'downloading', received, total, error: null }
    }
    if (this.ready(engine)) return { engine, status: 'ready', received: total, total, error: null }
    return { engine, status: 'missing', received: 0, total, error: this.failure?.engine === engine ? this.failure.message : null }
  }

  // Resolves when it ends, well or not: the state says how. Another download in progress is cancelled.
  async start(engine: TranscriptionEngine): Promise<void> {
    if (this.running?.engine === engine || this.ready(engine)) return
    this.cancel()
    const run = { engine, abort: new AbortController(), received: 0, preparing: false }
    this.running = run
    this.failure = null
    this.changed(engine)
    try {
      await this.download(run)
    } catch (error) {
      if (!run.abort.signal.aborted) {
        const message = error instanceof Error ? error.message : String(error)
        console.warn(`[marola] model download (${engine}) failed: ${message}`)
        this.failure = { engine, message }
      }
    }
    if (this.running === run) this.running = null
    this.changed(engine)
  }

  // What already arrived stays, for the next attempt.
  cancel(): void {
    const { running } = this
    this.running = null
    running?.abort.abort()
    if (running) this.changed(running.engine)
  }

  private async download(run: NonNullable<ModelDownload['running']>): Promise<void> {
    const { modelsDir, fetch } = this.options
    const { signal } = run.abort
    const files = run.engine === 'ultra' ? [VAD_MODEL] : [VAD_MODEL, ...PARAKEET_MODEL]
    let done = 0
    const progress = (received: number): void => {
      run.received = received
      // Many blocks arrive per second.
      if (Date.now() - this.lastChange > 200) this.changed(run.engine)
    }
    for (const model of files) {
      if (!existsSync(path.join(modelsDir, model.path))) {
        await downloadFile(model, modelsDir, fetch, signal, (bytes) => progress(done + bytes))
      }
      done += model.size
      progress(done)
    }
    if (run.engine !== 'ultra') return
    const helper = this.options.ultraHelper()
    if (!helper) throw new Error(t('Parakeet Ultra transcriber not found. Run: npm run native:build'))
    mkdirSync(path.join(modelsDir, ULTRA_DIR), { recursive: true })
    await prepareUltra(
      helper,
      modelsDir,
      signal,
      (fraction) => progress(done + fraction * ULTRA_SIZE),
      () => {
        if (run.preparing) return
        run.preparing = true
        this.changed(run.engine)
      }
    )
  }

  private changed(engine: TranscriptionEngine): void {
    this.lastChange = Date.now()
    this.options.onChange(this.state(engine))
  }
}

function totalSize(engine: TranscriptionEngine): number {
  return VAD_MODEL.size + (engine === 'ultra' ? ULTRA_SIZE : PARAKEET_MODEL.reduce((sum, model) => sum + model.size, 0))
}
