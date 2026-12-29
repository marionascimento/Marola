import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { DictationHelperCallbacks, PasteResult } from '../src/main/dictation/dictation-helper'
import { DictationService } from '../src/main/dictation/dictation-service'
import type { Transcriber } from '../src/main/transcription/types'
import { DEFAULT_STYLES, type DictationContext } from '../src/shared/dictation-format'
import type { DictationEntry, DictationPillState, DictationSettings } from '../src/shared/types'

const SLACK: DictationContext = {
  bundleId: 'com.tinyspeck.slackmacgap',
  appName: 'Slack',
  role: 'AXTextArea',
  url: null,
  before: '',
  secure: false,
  terms: []
}

// Fake executable, transcriber and pill: each audio block becomes a word from `words`.
function setup({
  words = ['Please', 'review', 'the', 'coolify.'],
  context = SLACK,
  paste = { ok: true } as PasteResult,
  settings = {} as Partial<DictationSettings>,
  meeting = false
} = {}) {
  let keys: DictationHelperCallbacks | null = null
  let current: DictationSettings = {
    enabled: true,
    key: 'fn',
    dictionary: 'Coolify',
    styles: DEFAULT_STYLES,
    screenContext: true,
    autoLearn: true,
    sounds: false,
    muteAudio: false,
    ...settings
  }
  const pasted: string[] = []
  const learning: boolean[] = []
  const muted: boolean[] = []
  const sounds: string[] = []
  const copied: string[] = []
  const saved: Omit<DictationEntry, 'id'>[] = []
  const pill: DictationPillState['phase'][] = []
  const sessions: boolean[] = []
  const closed: string[] = []
  let heard = 0
  const channel = (name: string): Transcriber => {
    let pending: string[] = []
    return {
      sampleRate: 16000,
      accept: async () => {
        const word = words[heard++]
        if (word) pending.push(word)
        return []
      },
      flush: async () => {
        const text = pending.join(' ')
        pending = []
        return text ? [{ startSec: 0, endSec: 1, text }] : []
      },
      partial: () => (pending.length ? { startSec: 0, text: pending.join(' ') } : null),
      close: () => closed.push(name)
    }
  }
  const service: DictationService = new DictationService({
    startHelper: (callbacks) => {
      keys = callbacks
      return {
        config: () => undefined,
        session: (active) => sessions.push(active),
        context: async (screen) => (screen ? context : { ...context, terms: [] }),
        paste: async (text, learn) => {
          pasted.push(text)
          learning.push(learn)
          return paste
        },
        mute: (on) => muted.push(on),
        status: async () => ({ fnUsage: 0, handy: false }),
        stop: () => undefined
      }
    },
    createWorker: async () => ({ alive: true, channel, close: () => undefined }),
    pill: {
      prepare: () => undefined,
      show: (state) => {
        pill.push(state.phase)
        // The pill closes the microphone when it sees "processing".
        if (state.phase === 'processing') queueMicrotask(() => service.micClosed(null))
      },
      play: (sound) => sounds.push(sound),
      close: () => undefined
    },
    settings: () => current,
    saveDictionary: (text) => (current = { ...current, dictionary: text }),
    accessibility: () => true,
    meetingActive: () => meeting,
    save: (entry) => saved.push(entry),
    copy: (text) => copied.push(text),
    changed: () => undefined,
    log: () => undefined
  })
  service.start()
  const key = (kind: 'shortcut' | 'escape', down: boolean, at = Date.now()): void => keys!.onKey({ kind, down, at })
  const edited = (before: string, after: string): void => keys!.onEdited(before, after)
  const dictionary = (): string => current.dictionary
  return { service, key, edited, dictionary, pasted, learning, muted, sounds, copied, saved, pill, sessions, closed }
}

const wait = (ms = 20): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))
// Waits for the dictation to end, however long the machine takes, and for whatever follows it.
async function finished(pill: DictationPillState['phase'][]): Promise<void> {
  const deadline = Date.now() + 5000
  while (['prepare', 'listening', 'processing'].includes(pill.at(-1) ?? 'prepare')) {
    if (Date.now() > deadline) assert.fail(`the dictation did not end: ${pill.join(', ')}`)
    await wait(5)
  }
  await wait()
}
// A 100 ms block at speech volume (RMS 0.05).
const block = (): Float32Array => new Float32Array(1600).fill(0.05)

test('hold, speak and release: the text gets the dictionary and the style of the app and is pasted', async () => {
  const { service, key, pasted, saved, pill, sessions, closed } = setup()
  // Pressed 1 s ago: the 300 ms have passed.
  key('shortcut', true, Date.now() - 1000)
  assert.equal(service.capturing, true)
  await wait()
  for (let index = 0; index < 4; index++) service.accept(block())
  await wait()
  key('shortcut', false)
  await finished(pill)
  // Slack is a work chat (casual): no final period; "coolify" becomes "Coolify".
  assert.deepEqual(pasted, ['Please review the Coolify'])
  assert.equal(saved[0].category, 'work_chat')
  assert.equal(saved[0].status, 'pasted')
  assert.deepEqual(pill.slice(0, 2), ['prepare', 'listening'])
  assert.deepEqual(pill.slice(-2), ['processing', 'idle'])
  assert.deepEqual(sessions, [true, false])
  assert.deepEqual(closed, ['dictation-1'])
  assert.equal(service.capturing, false)
})

test('without a field to paste into, the text stays on the clipboard and the pill says so', async () => {
  const { service, key, copied, saved, pill } = setup({ paste: { ok: false, reason: 'no_focus' } })
  key('shortcut', true, Date.now() - 1000)
  await wait()
  service.accept(block())
  service.accept(block())
  await wait()
  key('shortcut', false)
  await finished(pill)
  assert.deepEqual(copied, ['Please review'])
  assert.equal(saved[0].status, 'copied')
  assert.equal(pill.at(-1), 'copied')
})

test('a short tap and Esc cancel without pasting; empty speech and a password field are reported', async () => {
  const tap = setup()
  tap.key('shortcut', true)
  tap.service.accept(block())
  tap.key('shortcut', false)
  await wait(500)
  assert.deepEqual(tap.pasted, [])
  assert.equal(tap.pill.at(-1), 'idle')
  assert.deepEqual(tap.closed, ['dictation-1'])

  const escape = setup()
  escape.key('shortcut', true, Date.now() - 1000)
  await wait()
  escape.service.accept(block())
  escape.key('escape', true)
  await wait()
  assert.deepEqual(escape.pasted, [])
  assert.equal(escape.service.capturing, false)

  const empty = setup({ words: [] })
  empty.key('shortcut', true, Date.now() - 1000)
  await wait()
  empty.service.accept(block())
  empty.key('shortcut', false)
  await finished(empty.pill)
  assert.equal(empty.pill.at(-1), 'empty')
  assert.deepEqual(empty.saved, [])

  const secure = setup({ context: { ...SLACK, secure: true } })
  secure.key('shortcut', true, Date.now() - 1000)
  await wait()
  secure.service.accept(block())
  secure.service.accept(block())
  secure.key('shortcut', false)
  await finished(secure.pill)
  assert.deepEqual(secure.pasted, [])
  assert.equal(secure.pill.at(-1), 'error')
})

test('without speech volume, text the model made up from noise is not pasted', async () => {
  const { service, key, pasted, pill } = setup({ words: ['Never', 'looking', 'back.'] })
  key('shortcut', true, Date.now() - 1000)
  await wait()
  for (let index = 0; index < 3; index++) service.accept(new Float32Array(1600).fill(0.002))
  await wait()
  key('shortcut', false)
  await finished(pill)
  assert.deepEqual(pasted, [])
  assert.equal(pill.at(-1), 'empty')
})

// Holds the key for `blocks` blocks of speech and releases it.
async function dictate(fixture: ReturnType<typeof setup>, blocks = 4): Promise<void> {
  fixture.key('shortcut', true, Date.now() - 1000)
  // Longer than the start sound that plays before the Mac is muted.
  await wait(300)
  for (let index = 0; index < blocks; index++) fixture.service.accept(block())
  await wait()
  fixture.key('shortcut', false)
  await finished(fixture.pill)
  await wait(300)
}

test('screen context: names in the focused app fix the spelling, and do not when turned off', async () => {
  const words = ['I', 'talked', 'to', 'Kowalsky.']
  const context = { ...SLACK, terms: ['Carla Kowalski', 'Kowalski'] }
  const on = setup({ words, context })
  await dictate(on)
  assert.deepEqual(on.pasted, ['I talked to Kowalski'])
  const off = setup({ words, context, settings: { screenContext: false } })
  await dictate(off)
  assert.deepEqual(off.pasted, ['I talked to Kowalsky'])
})

test('sounds and muting: plays at the start and end, mutes the Mac while dictating, but not while a meeting is recording', async () => {
  const quiet = setup({ settings: { sounds: true, muteAudio: true } })
  await dictate(quiet)
  assert.deepEqual(quiet.sounds, ['start', 'stop'])
  assert.deepEqual(quiet.muted, [true, false])

  const recording = setup({ settings: { sounds: false, muteAudio: true }, meeting: true })
  await dictate(recording)
  assert.deepEqual(recording.muted, [])
  assert.deepEqual(recording.sounds, [])
})

test('automatic learning: the person\'s correction goes into the dictionary and the pill says so', async () => {
  const learn = setup()
  await dictate(learn)
  assert.deepEqual(learn.learning, [true])
  learn.edited('I opened Figna', 'I opened Figma')
  assert.equal(learn.dictionary(), 'Coolify\nfigna → Figma')
  assert.equal(learn.pill.at(-1), 'learned')

  const off = setup({ settings: { autoLearn: false } })
  await dictate(off)
  assert.deepEqual(off.learning, [false])
  off.edited('I opened Figna', 'I opened Figma')
  assert.equal(off.dictionary(), 'Coolify')
})
