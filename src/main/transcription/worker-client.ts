import { utilityProcess, type UtilityProcess } from 'electron'
import path from 'node:path'
import { getLocale, t } from '../../shared/i18n'
import type { EngineName } from './engine'
import type { PartialSegment, Transcriber, TranscriptSegment } from './types'
import type { TranscriberOptions } from './vad-transcriber'
import type { WorkerRequest, WorkerResponse } from './worker-protocol'

type Pending = { resolve: (response: WorkerResponse & { ok: true }) => void; reject: (error: Error) => void }
// Omit that preserves the union: each WorkerRequest variant without the `id` field.
type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never
type RequestBody = DistributiveOmit<WorkerRequest, 'id'>

// Transcription process with a shared engine and one transcriber per channel.
export interface TranscriptionWorker {
  readonly sampleRate: number
  readonly engine: EngineName
  // The process is still up (did not crash and was not closed).
  readonly alive: boolean
  channel(name: string): Transcriber
  // Ends the process. Pending calls fail.
  close(): void
}

// Runs the transcription in a utilityProcess. If the app closes in the middle of a transcription, the child
// process ends with it, without crashing the app.
export async function createTranscriptionWorker(options: TranscriberOptions): Promise<TranscriptionWorker> {
  const child = utilityProcess.fork(path.join(__dirname, 'transcription-worker.js'), [], {
    serviceName: 'Marola Transcription'
  })
  const worker = new WorkerProcess(child)
  try {
    const { sampleRate, engine } = await worker.request({ type: 'init', options, locale: getLocale() })
    worker.sampleRate = sampleRate ?? 16000
    worker.engine = engine ?? options.engine
    return worker
  } catch (error) {
    worker.close()
    throw error
  }
}

class WorkerProcess implements TranscriptionWorker {
  sampleRate = 16000
  engine: EngineName = 'ultra'
  private nextId = 1
  private readonly pending = new Map<number, Pending>()
  private exited = false
  private closed = false

  constructor(private readonly child: UtilityProcess) {
    child.on('message', (response: WorkerResponse) => {
      const call = this.pending.get(response.id)
      if (!call) return
      this.pending.delete(response.id)
      if (response.ok) call.resolve(response)
      else call.reject(new Error(response.error))
    })
    child.on('exit', (code) => {
      this.exited = true
      this.failAll(new Error(t('The transcription process exited (code {code})', { code })))
    })
  }

  channel(name: string): Transcriber {
    return new ChannelTranscriber(this, name)
  }

  get alive(): boolean {
    return !this.exited && !this.closed
  }

  close(): void {
    this.closed = true
    this.failAll(new Error(t('Transcription closed')))
    if (!this.exited) this.child.kill()
  }

  request(body: RequestBody): Promise<WorkerResponse & { ok: true }> {
    if (this.exited) return Promise.reject(new Error(t('The transcription process is not running')))
    const id = this.nextId++
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject })
      this.child.postMessage({ ...body, id })
    })
  }

  private failAll(error: Error): void {
    for (const call of this.pending.values()) call.reject(error)
    this.pending.clear()
  }
}

class ChannelTranscriber implements Transcriber {
  // Last partial text the worker sent for this channel.
  private latestPartial: PartialSegment | null = null

  constructor(
    private readonly worker: WorkerProcess,
    private readonly name: string
  ) {}

  get sampleRate(): number {
    return this.worker.sampleRate
  }

  async accept(samples: Float32Array): Promise<TranscriptSegment[]> {
    const response = await this.worker.request({ type: 'accept', channel: this.name, samples })
    this.latestPartial = response.partial ?? null
    return response.segments ?? []
  }

  async flush(): Promise<TranscriptSegment[]> {
    const response = await this.worker.request({ type: 'flush', channel: this.name })
    this.latestPartial = null
    return response.segments ?? []
  }

  partial(): PartialSegment | null {
    return this.latestPartial
  }

  // Releases the channel's VAD; the model stays loaded for the other channels.
  close(): void {
    this.worker.request({ type: 'close', channel: this.name }).catch(() => undefined)
  }
}
