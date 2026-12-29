import assert from 'node:assert/strict'
import { test } from 'node:test'
import { MeetingSession } from '../src/main/meeting'
import type { Transcriber } from '../src/main/transcription/types'
import type { TranscriptionWorker } from '../src/main/transcription/worker-client'

const RATE = 16000
const BLOCK = 1600

// Fake transcriber: stores the size of each chunk it gets and transcribes nothing.
function setup(): { session: MeetingSession; received: Record<string, number[]> } {
  const received: Record<string, number[]> = { mic: [], system: [] }
  const transcriber = (name: string): Transcriber => ({
    sampleRate: RATE,
    accept: async (samples) => {
      received[name].push(samples.length)
      return []
    },
    flush: async () => [],
    partial: () => null,
    close: () => undefined
  })
  const worker: TranscriptionWorker = { sampleRate: RATE, engine: 'sherpa', alive: true, channel: transcriber, close: () => undefined }
  const callbacks = { onSegment: () => undefined, onPartial: () => undefined, onError: () => undefined }
  return { session: MeetingSession.create(worker, callbacks, 0), received }
}

const block = (): Float32Array => new Float32Array(BLOCK)

test('microphone reopened: the gap until the first new block goes in as silence', () => {
  const { session, received } = setup()
  // 100 ms blocks arriving on time: 1.0 s, 1.1 s and 1.2 s after the start.
  assert.equal(session.accept('mic', block(), 1000), 0)
  assert.equal(session.accept('mic', block(), 1100), 0)
  assert.equal(session.accept('mic', block(), 1200), 0)
  assert.equal(session.offsetFor('mic'), 0.9)
  // The headset turned off: the next block only arrives 4 s later than expected.
  session.resume('mic')
  const silence = session.accept('mic', block(), 5300)
  assert.equal(silence, 4 * RATE)
  assert.deepEqual(received.mic, [BLOCK, BLOCK, BLOCK, 4 * RATE, BLOCK])
  // After the silence, the blocks are on time again: no gap, nothing extra.
  assert.equal(session.accept('mic', block(), 5400), 0)
  assert.equal(received.system.length, 0)
})

test('small gap, late block without reopening and huge gap', () => {
  const { session, received } = setup()
  session.accept('system', block(), 100)
  // Reopened with almost no gap (0.3 s): the normal delay, no silence.
  session.resume('system')
  assert.equal(session.accept('system', block(), 500), 0)
  // Without reopening, a late block gets no silence (the delay of the blocks varies).
  assert.equal(session.accept('system', block(), 3000), 0)
  // An hour without audio (the Mac slept): only 10 min go in, in 10 s chunks.
  session.resume('system')
  const silence = session.accept('system', block(), 3_603_000)
  assert.equal(silence, 600 * RATE)
  const chunks = received.system.slice(3, -1)
  assert.equal(chunks.length, 60)
  assert.ok(chunks.every((size) => size === 10 * RATE))
})
