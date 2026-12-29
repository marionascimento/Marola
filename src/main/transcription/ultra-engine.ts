import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import readline from 'node:readline'
import { t } from '../../shared/i18n'
import type { AsrEngine } from './engine'

// The first time, marola-transcriber downloads ~600 MB and compiles for the Neural Engine; after that it is
// ready in less than 1 s.
const READY_TIMEOUT_MS = 20 * 60 * 1000

type Pending = { resolve: (text: string) => void; reject: (error: Error) => void }

// FluidAudio's Parakeet Ultra, through the Swift executable in native/speech (marola-transcriber). The
// process stays open during the meeting; each segment goes through stdin and the text comes back through
// stdout (protocol described in its main.swift). If the parent process dies, stdin closes and the executable
// ends by itself.
export class UltraEngine implements AsrEngine {
  readonly name = 'ultra'
  private nextId = 1
  private readonly pending = new Map<number, Pending>()
  private exited = false
  private stderrTail = ''
  private onReady: () => void = () => undefined
  private onStartFailure: (error: Error) => void = () => undefined

  static start(helperPath: string, modelsDir: string): Promise<UltraEngine> {
    return new Promise((resolve, reject) => {
      const child = spawn(helperPath, ['--models-dir', modelsDir, '--language', 'pt'], {
        stdio: ['pipe', 'pipe', 'pipe']
      })
      const engine = new UltraEngine(child)
      const timer = setTimeout(() => {
        engine.close()
        reject(new Error(t('Parakeet Ultra did not get ready in time')))
      }, READY_TIMEOUT_MS)
      engine.onReady = () => {
        clearTimeout(timer)
        resolve(engine)
      }
      engine.onStartFailure = (error) => {
        clearTimeout(timer)
        reject(error)
      }
    })
  }

  private constructor(private readonly child: ChildProcessWithoutNullStreams) {
    readline.createInterface({ input: child.stdout }).on('line', (line) => this.onLine(line))
    child.stderr.on('data', (data: Buffer) => {
      this.stderrTail = (this.stderrTail + data.toString('utf8')).slice(-2000)
    })
    // If the executable dies in the middle of a write, the EPIPE becomes an error of the request, not of the
    // app.
    child.stdin.on('error', () => undefined)
    child.on('error', (error) => this.fail(error))
    child.on('exit', (code) => {
      const reason = this.stderrTail.trim().split('\n').filter((l) => l.startsWith('marola-transcriber')).pop()
      this.fail(new Error(reason ?? t('{helper} exited (code {code})', { helper: 'marola-transcriber', code: String(code) })))
    })
  }

  decode(samples: Float32Array): Promise<string> {
    if (this.exited) return Promise.reject(new Error(t('Parakeet Ultra is not running')))
    const id = this.nextId++
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject })
      this.child.stdin.write(`${JSON.stringify({ id, samples: samples.length })}\n`)
      // Own copy: the stream only sends later, and the source array is not ours.
      this.child.stdin.write(Buffer.from(samples.buffer.slice(samples.byteOffset, samples.byteOffset + samples.byteLength)))
    })
  }

  // Process of marola-transcriber, to measure its CPU in the benchmark.
  get pid(): number | undefined {
    return this.child.pid
  }

  close(): void {
    this.fail(new Error(t('Transcription closed')))
    this.child.stdin.end()
  }

  private onLine(line: string): void {
    let message: { event?: string; id?: number; text?: string; error?: string }
    try {
      message = JSON.parse(line)
    } catch {
      return
    }
    if (message.event === 'ready') return this.onReady()
    if (message.id === undefined) return
    const call = this.pending.get(message.id)
    if (!call) return
    this.pending.delete(message.id)
    if (message.error !== undefined) call.reject(new Error(`Parakeet Ultra: ${message.error}`))
    else call.resolve(message.text ?? '')
  }

  private fail(error: Error): void {
    if (this.exited) return
    this.exited = true
    this.onStartFailure(error)
    for (const call of this.pending.values()) call.reject(error)
    this.pending.clear()
  }
}
