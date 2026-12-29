import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { existsSync } from 'node:fs'
import readline from 'node:readline'
import type { DictationContext } from '../../shared/dictation-format'
import type { DictationKey, KeyEvent } from '../../shared/dictation-keys'
import { t } from '../../shared/i18n'
import { desktopHelper } from '../desktop/helpers'

export interface HelperStatus {
  fnUsage: number | null
  handy: boolean
}

export interface DictationHelperCallbacks {
  onReady(status: HelperStatus): void
  onKey(event: KeyEvent): void
  // The user edited the pasted text (with `learn` in paste).
  onEdited(pasted: string, edited: string): void
  onPermissionDenied(): void
  onError(message: string): void
}

export type PasteResult = { ok: true } | { ok: false; reason: string }

// The executable answers in milliseconds; longer than this, it is stuck.
const REPLY_TIMEOUT_MS = 3000

// marola-dictation (native/desktop): listens to the shortcut key, reads the focused field and pastes the
// text. One JSON line per event on stdout and one command per line on stdin.
export class DictationHelper {
  private nextId = 1
  private readonly replies = new Map<number, (event: Record<string, unknown>) => void>()
  private stopping = false

  private constructor(private readonly child: ChildProcessWithoutNullStreams) {}

  static start(callbacks: DictationHelperCallbacks): DictationHelper | null {
    const executable = desktopHelper('marola-dictation')
    if (!existsSync(executable)) return null
    const helper = new DictationHelper(spawn(executable, []))
    readline.createInterface({ input: helper.child.stdout }).on('line', (line) => {
      let event: Record<string, unknown>
      try {
        event = JSON.parse(line)
      } catch {
        return
      }
      if (event.event === 'key') {
        const kind = event.kind
        if (kind === 'shortcut' || kind === 'space' || kind === 'escape' || kind === 'other') {
          callbacks.onKey({ kind, down: event.down === true, at: typeof event.at === 'number' ? event.at : Date.now() })
        }
      } else if (event.event === 'edited') {
        if (typeof event.pasted === 'string' && typeof event.edited === 'string') callbacks.onEdited(event.pasted, event.edited)
      } else if (event.event === 'ready') {
        callbacks.onReady(status(event))
      } else if (event.event === 'permission-denied') {
        callbacks.onPermissionDenied()
      } else if (typeof event.id === 'number') {
        helper.replies.get(event.id)?.(event)
        helper.replies.delete(event.id)
      }
    })
    helper.child.stderr.on('data', () => undefined)
    helper.child.on('error', (error) => callbacks.onError(error.message))
    helper.child.on('exit', (code) => {
      for (const reply of helper.replies.values()) reply({ ok: false, reason: 'helper_exited' })
      helper.replies.clear()
      if (!helper.stopping && code !== 2) callbacks.onError(t('{helper} exited (code {code})', { helper: 'marola-dictation', code: String(code) }))
    })
    // If the app dies, stdin closes and the executable ends by itself.
    helper.child.stdin.on('error', () => undefined)
    return helper
  }

  config(key: DictationKey): void {
    this.send({ cmd: 'config', key, space: true })
  }

  // During a dictation, Esc belongs to it (it does not reach the focused app).
  session(active: boolean): void {
    this.send({ cmd: 'session', active })
  }

  async context(screen: boolean): Promise<DictationContext | null> {
    const event = await this.request({ cmd: 'context', screen })
    if (!event || event.event !== 'context') return null
    const text = (value: unknown): string | null => (typeof value === 'string' ? value : null)
    return {
      bundleId: text(event.bundleId),
      appName: text(event.appName),
      role: text(event.role),
      url: text(event.url),
      before: text(event.before),
      secure: event.secure === true,
      terms: Array.isArray(event.terms) ? event.terms.filter((term): term is string => typeof term === 'string') : []
    }
  }

  async paste(text: string, learn: boolean): Promise<PasteResult> {
    const event = await this.request({ cmd: 'paste', text, learn })
    if (event?.ok === true) return { ok: true }
    return { ok: false, reason: typeof event?.reason === 'string' ? event.reason : 'no_reply' }
  }

  mute(on: boolean): void {
    this.send({ cmd: 'mute', on })
  }

  async status(): Promise<HelperStatus | null> {
    const event = await this.request({ cmd: 'status' })
    return event ? status(event) : null
  }

  stop(): void {
    this.stopping = true
    this.child.kill('SIGTERM')
  }

  private send(command: Record<string, unknown>): void {
    if (this.child.stdin.writable) this.child.stdin.write(`${JSON.stringify(command)}\n`)
  }

  private request(command: Record<string, unknown>): Promise<Record<string, unknown> | null> {
    const id = this.nextId++
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.replies.delete(id)
        resolve(null)
      }, REPLY_TIMEOUT_MS)
      this.replies.set(id, (event) => {
        clearTimeout(timer)
        resolve(event)
      })
      this.send({ ...command, id })
    })
  }
}

function status(event: Record<string, unknown>): HelperStatus {
  return { fnUsage: typeof event.fnUsage === 'number' ? event.fnUsage : null, handy: event.handy === true }
}
