import {
  addCorrections,
  applyDictionary,
  learnedCorrections,
  parseDictionary,
  type DictionaryEntry
} from '../../shared/dictation-dictionary'
import { appCategory, formatDictation, type DictationContext } from '../../shared/dictation-format'
import { DictationGestures, type GestureAction, type KeyEvent } from '../../shared/dictation-keys'
import { t } from '../../shared/i18n'
import type {
  DictationEntry,
  DictationPillState,
  DictationSettings,
  DictationStatus,
  TranscriptSegment
} from '../../shared/types'
import { rms } from '../audio/system-audio'
import type { Transcriber } from '../transcription/types'
import type { TranscriptionWorker } from '../transcription/worker-client'
import type { DictationHelperCallbacks, HelperStatus, PasteResult } from './dictation-helper'

// What the service uses from the executable (DictationHelper); a fake in the tests.
export interface DictationKeys {
  config(key: DictationSettings['key']): void
  session(active: boolean): void
  // With `screen`, the names and terms of the visible text come along.
  context(screen: boolean): Promise<DictationContext | null>
  // With `learn`, the executable follows the user's corrections to the pasted text.
  paste(text: string, learn: boolean): Promise<PasteResult>
  mute(on: boolean): void
  status(): Promise<HelperStatus | null>
  stop(): void
}

export interface DictationDeps {
  startHelper(callbacks: DictationHelperCallbacks): DictationKeys | null
  // The dictation transcription process (same engine as the meetings).
  createWorker(): Promise<Pick<TranscriptionWorker, 'channel' | 'close' | 'alive'>>
  pill: { prepare(): void; show(state: DictationPillState): void; play(sound: 'start' | 'stop'): void; close(): void }
  settings(): DictationSettings
  // The dictionary gained the user's corrections.
  saveDictionary(text: string): void
  accessibility(): boolean
  // A meeting is recording: the Mac sound is not muted (the user is listening to the call).
  meetingActive(): boolean
  save(entry: Omit<DictationEntry, 'id'>): void
  copy(text: string): void
  // The state or the history changed (the settings screen reloads).
  changed(): void
  log(message: string): void
}

// How long the pill stays visible after the end.
const EMPTY_MS = 2500
const NOTICE_MS = 5000
// Wait for the microphone to close (the last blocks to arrive) before transcribing the end.
const MIC_CLOSE_WAIT_MS = 600
// Words of the partial text in the pill.
const PILL_WORDS = 12
// The notice with the words that joined the dictionary.
const LEARNED_MS = 4000
// The start sound plays before the Mac sound is muted.
const MUTE_DELAY_MS = 250
// Real speech: at least 200 ms (2 blocks) above this level. Without this, the model makes up sentences from
// room noise, and the dictation would paste them.
const SPEECH_RMS = 0.008
const MIN_SPEECH_BLOCKS = 2

const NO_CONTEXT: DictationContext = {
  bundleId: null,
  appName: null,
  role: null,
  url: null,
  before: null,
  secure: false,
  terms: []
}

interface Session {
  id: number
  startedAt: number
  channel: Promise<Transcriber>
  segments: TranscriptSegment[]
  context: Promise<DictationContext | null>
  confirmed: boolean
  handsFree: boolean
  finishing: boolean
  // Blocks at speech level.
  loud: number
  // The Mac sound was muted by this dictation.
  muted: boolean
  // Blocks go in order, one at a time.
  queue: Promise<void>
  micClosed: Promise<string | null>
  closeMic(error: string | null): void
}

// Dictation in any app: the shortcut key (marola-dictation) turns it on and off, the pill opens the
// microphone, the dictation transcription process turns speech into text, which goes through the dictionary
// and the formatting for the focused app and is pasted there.
export class DictationService {
  private helper: DictationKeys | null = null
  private helperStatus: HelperStatus = { fnUsage: null, handy: false }
  private ready = false
  private error: string | null = null
  // Exited for lack of the Accessibility permission: comes back by itself once it is given.
  private waitingPermission = false
  private worker: Promise<Pick<TranscriptionWorker, 'channel' | 'close' | 'alive'>> | null = null
  private readonly gestures = new DictationGestures()
  private timer: ReturnType<typeof setTimeout> | null = null
  private hideTimer: ReturnType<typeof setTimeout> | null = null
  private session: Session | null = null
  private nextSession = 1

  constructor(private readonly deps: DictationDeps) {}

  get enabled(): boolean {
    return this.helper !== null
  }

  // Dictation microphone open: the meeting being recorded gets silence instead of the dictated speech.
  get capturing(): boolean {
    return this.session !== null
  }

  start(): void {
    if (this.helper) return
    this.error = null
    this.ready = false
    this.waitingPermission = false
    this.helper = this.deps.startHelper({
      onReady: (status) => {
        this.ready = true
        this.helperStatus = status
        this.deps.changed()
      },
      onKey: (event) => this.key(event),
      onEdited: (pasted, edited) => this.learn(pasted, edited),
      onPermissionDenied: () => {
        this.fail(t('No Accessibility permission'))
        this.waitingPermission = true
      },
      onError: (message) => this.fail(message)
    })
    if (!this.helper) {
      this.error = t('marola-dictation not found (run npm run native:build)')
      this.deps.changed()
      return
    }
    this.helper.config(this.deps.settings().key)
    this.deps.pill.prepare()
    this.ensureWorker()
  }

  stop(): void {
    this.waitingPermission = false
    // Even a dictation that is finishing stops here: without the executable, there is nowhere to paste.
    if (this.session) this.end(this.session)
    // Nothing reopens the pill after it is closed (the app may be quitting).
    for (const timer of [this.timer, this.hideTimer]) if (timer) clearTimeout(timer)
    this.timer = null
    this.hideTimer = null
    this.helper?.stop()
    this.helper = null
    this.ready = false
    this.closeWorker()
    this.deps.pill.close()
    this.deps.changed()
  }

  // The shortcut key changed.
  configure(): void {
    this.gestures.clear()
    this.helper?.config(this.deps.settings().key)
  }

  // The transcription engine changed: the next dictation opens the new process.
  restartWorker(): void {
    if (!this.helper) return
    this.closeWorker()
    this.ensureWorker()
  }

  async status(): Promise<DictationStatus> {
    const accessibility = this.deps.accessibility()
    // The permission arrived after the executable exited without it: try again.
    if (this.waitingPermission && accessibility) this.start()
    const fresh = this.ready ? await this.helper?.status() : null
    if (fresh) this.helperStatus = fresh
    return { listening: this.ready, accessibility, ...this.helperStatus, error: this.error }
  }

  // Microphone block from the pill.
  accept(samples: Float32Array): void {
    const session = this.session
    if (!session || session.finishing) return
    if (rms(samples) >= SPEECH_RMS) session.loud++
    session.queue = session.queue.then(async () => {
      const channel = await session.channel
      session.segments.push(...(await channel.accept(samples)))
      if (session.confirmed && this.session === session && !session.finishing) {
        this.show({ phase: 'listening', handsFree: session.handsFree, text: lastWords(session, channel) })
      }
    })
    session.queue.catch(() => undefined)
  }

  // The pill closed the microphone (at the end of the dictation) or could not open it.
  micClosed(error: string | null): void {
    const session = this.session
    if (!session) return
    session.closeMic(error)
    if (error && !session.finishing) {
      this.end(session)
      this.notice({ phase: 'error', message: `Microfone: ${error}` })
    }
  }

  private key(event: KeyEvent): void {
    this.run(this.gestures.handle(event))
  }

  private run(actions: GestureAction[]): void {
    for (const action of actions) {
      if (action === 'prepare') this.prepare()
      else if (action === 'start') this.confirm()
      else if (action === 'lock') this.lock()
      else if (action === 'cancel') this.cancel()
      else void this.finish()
    }
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    const deadline = this.gestures.deadline()
    if (deadline !== null) {
      this.timer = setTimeout(() => this.run(this.gestures.tick(Date.now())), Math.max(0, deadline - Date.now()))
    }
  }

  private prepare(): void {
    if (this.session || !this.helper) return
    if (this.hideTimer) clearTimeout(this.hideTimer)
    const id = this.nextSession++
    let closeMic: (error: string | null) => void = () => undefined
    const micClosed = new Promise<string | null>((resolve) => (closeMic = resolve))
    const channel = this.ensureWorker().then((worker) => worker.channel(`dictation-${id}`))
    channel.catch(() => undefined)
    this.session = {
      id,
      startedAt: Date.now(),
      channel,
      segments: [],
      context: this.helper.context(this.deps.settings().screenContext),
      confirmed: false,
      handsFree: false,
      finishing: false,
      loud: 0,
      muted: false,
      queue: Promise.resolve(),
      micClosed,
      closeMic
    }
    this.helper.session(true)
    this.show({ phase: 'prepare' })
  }

  // The key pressed again while the previous dictation is still being transcribed does not affect it.
  private confirm(): void {
    const session = this.session
    if (!session || session.finishing) return
    session.confirmed = true
    this.show({ phase: 'listening', handsFree: session.handsFree, text: '' })
    const settings = this.deps.settings()
    if (settings.sounds) this.deps.pill.play('start')
    if (settings.muteAudio && !this.deps.meetingActive()) {
      setTimeout(() => {
        if (this.session !== session || session.finishing) return
        session.muted = true
        this.helper?.mute(true)
      }, settings.sounds ? MUTE_DELAY_MS : 0)
    }
  }

  private lock(): void {
    const session = this.session
    if (!session || session.finishing) return
    session.handsFree = true
    this.show({ phase: 'listening', handsFree: true, text: '' })
  }

  private cancel(): void {
    const session = this.session
    if (!session || session.finishing) return
    this.end(session)
    this.show({ phase: 'idle' })
  }

  private async finish(): Promise<void> {
    const session = this.session
    if (!session || session.finishing) return
    session.finishing = true
    this.show({ phase: 'processing' })
    try {
      await Promise.race([session.micClosed, delay(MIC_CLOSE_WAIT_MS)])
      await session.queue.catch(() => undefined)
      const channel = await session.channel
      session.segments.push(...(await channel.flush()))
      const raw = session.segments
        .map((segment) => segment.text.trim())
        .filter(Boolean)
        .join(' ')
      const context = (await session.context) ?? NO_CONTEXT
      // Turned off halfway (or the app is quitting): nothing else shows up or gets pasted.
      if (this.session !== session) return
      this.end(session)
      const settings = this.deps.settings()
      if (settings.sounds) this.deps.pill.play('stop')
      const seconds = ((Date.now() - session.startedAt) / 1000).toFixed(1)
      if (!raw || session.loud < MIN_SPEECH_BLOCKS) {
        this.deps.log(`dictation: ${seconds} s, no speech${raw ? ' (text made up from noise left out)' : ''}`)
        return this.notice({ phase: 'empty' }, EMPTY_MS)
      }
      if (context.secure) {
        this.deps.log(`dictation: ${seconds} s, password field`)
        return this.notice({ phase: 'error', message: t('Password field: dictation does not write here') })
      }
      // The user's dictionary and, with the screen context, the names and terms of the focused app.
      const screen: DictionaryEntry[] = settings.screenContext ? context.terms.map((term) => ({ spoken: [], written: term })) : []
      const entries = [...parseDictionary(settings.dictionary), ...screen]
      const text = formatDictation(applyDictionary(raw, entries), context, settings.styles)
      const category = appCategory(context)
      const result = await (this.helper?.paste(text, settings.autoLearn) ??
        Promise.resolve<PasteResult>({ ok: false, reason: 'no_helper' }))
      const where = `${context.appName ?? 'unknown app'} (${category})`
      if (result.ok) {
        this.deps.log(`dictation: ${seconds} s, ${text.length} characters pasted into ${where}`)
        this.show({ phase: 'idle' })
      } else {
        this.deps.log(`dictation: ${seconds} s, not pasted into ${where} (${result.reason}); left on the clipboard`)
        this.deps.copy(text.trim())
        this.notice({ phase: 'copied', text: text.trim() })
      }
      this.deps.save({
        createdAt: session.startedAt,
        appName: context.appName,
        category,
        text: text.trim(),
        status: result.ok ? 'pasted' : 'copied'
      })
      this.deps.changed()
    } catch (error) {
      if (this.session !== session) return
      this.end(session)
      const message = error instanceof Error ? error.message : String(error)
      this.deps.log(`dictation failed: ${message}`)
      this.notice({ phase: 'error', message: t('Could not transcribe the dictation') })
    }
  }

  // Closes the dictation: the transcription channel, Esc and the Mac sound back.
  private end(session: Session): void {
    if (this.session !== session) return
    this.session = null
    this.gestures.clear()
    this.helper?.session(false)
    if (session.muted) this.helper?.mute(false)
    session.channel.then((channel) => channel.close()).catch(() => undefined)
  }

  // The user corrected the pasted text: the spelling corrections go into the dictionary.
  private learn(pasted: string, edited: string): void {
    const settings = this.deps.settings()
    if (!settings.autoLearn) return
    const { text, added } = addCorrections(settings.dictionary, learnedCorrections(pasted, edited))
    if (added.length === 0) return
    this.deps.saveDictionary(text)
    this.deps.log(`dictation: ${added.length} corrections added to the dictionary`)
    this.deps.changed()
    // Without disturbing a dictation in progress.
    if (!this.session) this.notice({ phase: 'learned', words: added }, LEARNED_MS)
  }

  private show(state: DictationPillState): void {
    if (this.hideTimer) clearTimeout(this.hideTimer)
    this.hideTimer = null
    this.deps.pill.show(state)
  }

  // A notice in the pill that goes away by itself (the microphone is already closed).
  private notice(state: DictationPillState, ms = NOTICE_MS): void {
    this.show(state)
    this.hideTimer = setTimeout(() => this.deps.pill.show({ phase: 'idle' }), ms)
  }

  private fail(message: string): void {
    this.cancel()
    this.helper = null
    this.ready = false
    this.error = message
    this.deps.log(`dictation: ${message}`)
    this.deps.changed()
  }

  private ensureWorker(): Promise<Pick<TranscriptionWorker, 'channel' | 'close' | 'alive'>> {
    const current = this.worker
    if (current) {
      // A process that crashed is replaced at the next dictation.
      const checked = current.then((worker) => (worker.alive ? worker : null)).catch(() => null)
      this.worker = checked.then((worker) => worker ?? this.deps.createWorker())
    } else {
      this.worker = this.deps.createWorker()
    }
    this.worker.catch((error) => this.deps.log(`dictation: transcription did not open: ${error instanceof Error ? error.message : error}`))
    return this.worker
  }

  private closeWorker(): void {
    this.worker?.then((worker) => worker.close()).catch(() => undefined)
    this.worker = null
  }
}

// The last words of what was said so far, for the pill.
function lastWords(session: Session, channel: Transcriber): string {
  const text = [...session.segments.map((segment) => segment.text), channel.partial()?.text ?? '']
    .join(' ')
    .trim()
    .split(/\s+/)
  return text.slice(-PILL_WORDS).join(' ')
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
