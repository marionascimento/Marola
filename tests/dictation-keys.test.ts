import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DictationGestures, DOUBLE_TAP_MS, HOLD_MS, MAX_DICTATION_MS, type KeyEvent } from '../src/shared/dictation-keys'

const key = (kind: KeyEvent['kind'], down: boolean, at: number): KeyEvent => ({ kind, down, at })

test('holding the shortcut opens the microphone at once, counts after 300 ms and finishes on release', () => {
  const gestures = new DictationGestures()
  assert.deepEqual(gestures.handle(key('shortcut', true, 0)), ['prepare'])
  assert.equal(gestures.deadline(), HOLD_MS)
  assert.deepEqual(gestures.tick(HOLD_MS - 1), [])
  assert.deepEqual(gestures.tick(HOLD_MS), ['start'])
  // Another key while the shortcut is held does not interrupt.
  assert.deepEqual(gestures.handle(key('other', true, 900)), [])
  assert.deepEqual(gestures.handle(key('shortcut', false, 2000)), ['finish'])
  assert.equal(gestures.active, false)
})

test('a single short tap cancels after waiting for the second tap', () => {
  const gestures = new DictationGestures()
  gestures.handle(key('shortcut', true, 0))
  assert.deepEqual(gestures.handle(key('shortcut', false, 100)), [])
  assert.equal(gestures.deadline(), 100 + DOUBLE_TAP_MS)
  assert.deepEqual(gestures.tick(100 + DOUBLE_TAP_MS), ['cancel'])
  assert.equal(gestures.active, false)
})

test('two taps turn on hands-free, which ends on the next tap', () => {
  const gestures = new DictationGestures()
  gestures.handle(key('shortcut', true, 0))
  gestures.handle(key('shortcut', false, 80))
  assert.deepEqual(gestures.handle(key('shortcut', true, 250)), ['start', 'lock'])
  // Releasing the key of the second tap does not finish.
  assert.deepEqual(gestures.handle(key('shortcut', false, 330)), [])
  assert.deepEqual(gestures.tick(5000), [])
  assert.deepEqual(gestures.handle(key('shortcut', true, 8000)), ['finish'])
})

test('the shortcut with Space locks hands-free, before or after the 300 ms', () => {
  const quick = new DictationGestures()
  quick.handle(key('shortcut', true, 0))
  assert.deepEqual(quick.handle(key('space', true, 120)), ['start', 'lock'])
  assert.deepEqual(quick.handle(key('shortcut', false, 200)), [])
  assert.deepEqual(quick.handle(key('shortcut', true, 3000)), ['finish'])

  const held = new DictationGestures()
  held.handle(key('shortcut', true, 0))
  held.tick(HOLD_MS)
  assert.deepEqual(held.handle(key('space', true, 900)), ['lock'])
  assert.deepEqual(held.handle(key('shortcut', false, 1000)), [])
})

test('the shortcut with another key (fn+arrow) and Esc cancel', () => {
  const combo = new DictationGestures()
  combo.handle(key('shortcut', true, 0))
  assert.deepEqual(combo.handle(key('other', true, 50)), ['cancel'])
  assert.deepEqual(combo.handle(key('shortcut', false, 90)), [])

  const escape = new DictationGestures()
  escape.handle(key('shortcut', true, 0))
  escape.tick(HOLD_MS)
  assert.deepEqual(escape.handle(key('escape', true, 1000)), ['cancel'])
  assert.deepEqual(escape.handle(key('shortcut', false, 1100)), [])
  // Esc without a dictation does nothing.
  assert.deepEqual(escape.handle(key('escape', true, 2000)), [])
})

test('a late tick applies before the key, and the dictation finishes by itself at the limit', () => {
  const gestures = new DictationGestures()
  gestures.handle(key('shortcut', true, 0))
  // The 300 ms timer did not run, but the key was released much later: a hold, not a tap.
  assert.deepEqual(gestures.handle(key('shortcut', false, 1500)), ['start', 'finish'])

  const long = new DictationGestures()
  long.handle(key('shortcut', true, 0))
  long.handle(key('space', true, 100))
  assert.deepEqual(long.tick(MAX_DICTATION_MS), ['finish'])
})
