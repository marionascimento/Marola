import assert from 'node:assert/strict'
import { test } from 'node:test'
import { withoutEchoes } from '../src/shared/echo'
import type { StoredSegment } from '../src/shared/types'

const seg = (channel: 'mic' | 'system', startSec: number, endSec: number, text: string): StoredSegment => ({
  channel,
  startSec,
  endSec,
  text
})

test('removes the microphone segment that repeats the system audio at the same time', () => {
  const system = seg('system', 10, 16, 'The September costs came in fifteen percent over the café budget.')
  // The microphone picked up the speaker, with different recognition errors.
  const echo = seg('mic', 10.4, 16.2, 'the september costs came in 15% over the cafe budget')
  assert.deepEqual(withoutEchoes([system, echo]), [system])
})

test('keeps what you really said, even close to the system audio', () => {
  const system = seg('system', 10, 16, 'The September costs came in over budget.')
  const reply = seg('mic', 16.5, 20, 'Then let us take this to the board on Thursday.')
  assert.deepEqual(withoutEchoes([system, reply]), [system, reply])
})

test('keeps the same sentence when it was said at another moment', () => {
  const system = seg('system', 10, 14, 'We need to review the pull request today.')
  const later = seg('mic', 60, 64, 'We need to review the pull request today.')
  assert.deepEqual(withoutEchoes([system, later]), [system, later])
})

test('a short segment is only an echo when it matches entirely', () => {
  const system = seg('system', 5, 7, 'Great, thanks.')
  assert.deepEqual(withoutEchoes([system, seg('mic', 5.2, 6, 'Great.')]), [system])
  const own = seg('mic', 5.2, 6, 'Great, everyone.')
  assert.deepEqual(withoutEchoes([system, own]), [system, own])
})

test('without system audio nothing is removed', () => {
  const mic = [seg('mic', 0, 4, 'Good morning, everyone.'), seg('mic', 5, 9, 'Let us start.')]
  assert.deepEqual(withoutEchoes(mic), mic)
})
