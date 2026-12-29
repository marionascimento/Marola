import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { existsSync } from 'node:fs'
import readline from 'node:readline'
import { t } from '../../shared/i18n'

// 100 ms at 16 kHz, the same block size as the microphone.
const BLOCK_SAMPLES = 1600
const BLOCK_BYTES = BLOCK_SAMPLES * Float32Array.BYTES_PER_ELEMENT

// The capturer sends blocks all the time, with silence when nothing is playing. With no block for this long,
// it hung or crashed: start another. Each new attempt without audio waits twice as long, up to the maximum,
// so a capturer that cannot open does not fill the log.
const STALL_MS = 5000
const MAX_RETRY_MS = 60_000
// When stopping, a capturer that does not exit after SIGTERM gets SIGKILL: it can hang in AudioDeviceStop and
// stay alive holding the tap after the meeting.
const KILL_AFTER_MS = 2000

function permissionDenied(): string {
  return t(
    'macOS did not allow system audio. Allow it in System Settings > Privacy & Security > Screen & System Audio Recording, in the "System Audio Recording Only" section, and start the meeting again.'
  )
}

export interface SystemAudioCallbacks {
  onBlock(samples: Float32Array): void
  // From here until the next block some audio may be missing: the output changed or the capturer was opened
  // again.
  onGap(): void
  // Error for the screen: no permission (the capture stops) or a capturer that never opened.
  onError(message: string): void
}

export interface SystemAudioOptions {
  args?: string[]
  stallMs?: number
  maxRetryMs?: number
  killAfterMs?: number
}

// System audio (the voice of the other participants) through the native capturer (native/audio-tap), which
// uses a Core Audio Tap and only needs the "System Audio Recording Only" permission. It is watched during the
// meeting: if it crashes or stops sending audio (a Bluetooth headset running out of battery is enough),
// another one is opened, so the rest of the meeting keeps the system audio.
export class SystemAudioCapture {
  private child: ChildProcessWithoutNullStreams | null = null
  private pending = Buffer.alloc(0)
  private stopped = false
  private delivered = false
  private reported = false
  private lastBlockAt = Date.now()
  private readonly stallMs: number
  private retryMs: number
  private readonly watchdog: NodeJS.Timeout

  private constructor(
    private readonly helper: string,
    private readonly callbacks: SystemAudioCallbacks,
    private readonly options: SystemAudioOptions
  ) {
    this.stallMs = options.stallMs ?? STALL_MS
    this.retryMs = this.stallMs
    this.open()
    this.watchdog = setInterval(() => this.checkStalled(), Math.min(1000, this.stallMs / 2))
  }

  static start(helper: string, callbacks: SystemAudioCallbacks, options: SystemAudioOptions = {}): SystemAudioCapture {
    if (!existsSync(helper)) {
      throw new Error(t('System audio capturer not found. Run: npm run native:build'))
    }
    return new SystemAudioCapture(helper, callbacks, options)
  }

  stop(): void {
    this.stopped = true
    clearInterval(this.watchdog)
    const child = this.child
    this.child = null
    if (!child || child.exitCode !== null || child.signalCode !== null) return
    const kill = setTimeout(() => {
      console.warn('[marola-audio-tap] did not exit when stopping: SIGKILL')
      child.kill('SIGKILL')
    }, this.options.killAfterMs ?? KILL_AFTER_MS)
    child.once('exit', () => clearTimeout(kill))
    child.kill('SIGTERM')
  }

  private open(): void {
    const child = spawn(this.helper, this.options.args ?? [], { stdio: ['pipe', 'pipe', 'pipe'] })
    this.child = child
    this.pending = Buffer.alloc(0)
    // A replaced capturer can still send something before it ends; only the current one counts.
    child.stdout.on('data', (data: Buffer) => {
      if (this.child === child) this.onData(data)
    })
    readline.createInterface({ input: child.stderr }).on('line', (line) => {
      if (this.child === child) this.onEvent(line)
    })
    child.on('error', (error) => console.warn(`[marola-audio-tap] ${error.message}`))
    child.on('exit', (code, signal) => {
      if (this.child === child && !this.stopped) console.warn(`[marola-audio-tap] stopped (${signal ?? `code ${code}`})`)
    })
  }

  private checkStalled(): void {
    const silentMs = Date.now() - this.lastBlockAt
    if (this.stopped || silentMs < this.retryMs) return
    console.warn(`[marola] no system audio for ${Math.round(silentMs / 1000)} s: opening the capturer again`)
    // When hung, it may not respond to SIGTERM; its tap and aggregate device go away with the process.
    this.child?.kill('SIGKILL')
    this.callbacks.onGap()
    this.lastBlockAt = Date.now()
    this.retryMs = Math.min(this.retryMs * 2, this.options.maxRetryMs ?? MAX_RETRY_MS)
    this.open()
  }

  private onData(data: Buffer): void {
    this.lastBlockAt = Date.now()
    this.retryMs = this.stallMs
    this.delivered = true
    let buffer = this.pending.length > 0 ? Buffer.concat([this.pending, data]) : data
    while (buffer.length >= BLOCK_BYTES) {
      // Copy into an ArrayBuffer of its own, aligned for Float32Array.
      const block = new Float32Array(BLOCK_SAMPLES)
      new Uint8Array(block.buffer).set(buffer.subarray(0, BLOCK_BYTES))
      this.callbacks.onBlock(block)
      buffer = buffer.subarray(BLOCK_BYTES)
    }
    this.pending = Buffer.from(buffer)
  }

  private onEvent(line: string): void {
    let event: { event?: string; message?: string; status?: number }
    try {
      event = JSON.parse(line)
    } catch {
      return
    }
    console.log('[marola-audio-tap]', line)
    if (event.event === 'permission-denied') {
      this.stop()
      this.callbacks.onError(permissionDenied())
    } else if (event.event === 'output-changed') {
      this.callbacks.onGap()
    } else if (event.event === 'error' && !this.delivered && !this.reported) {
      // On the first opening the screen shows the error; it keeps trying.
      this.reported = true
      const status = event.status === undefined ? '' : ` (OSStatus ${event.status})`
      this.callbacks.onError(t('System audio capturer: {message}', { message: `${event.message}${status}` }))
    }
  }
}

export function rms(samples: Float32Array): number {
  let sum = 0
  for (const s of samples) sum += s * s
  return Math.sqrt(sum / samples.length)
}
