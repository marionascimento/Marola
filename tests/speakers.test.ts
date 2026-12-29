import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { setLocale } from '../src/shared/i18n'
import { aiSpeakerLabel, assignSpeakers, mergeIdentified, speakerLabel } from '../src/shared/speakers'
import { aiTranscriptText, transcriptText } from '../src/shared/transcript-text'
import type { StoredSegment } from '../src/shared/types'

afterEach(() => setLocale('en'))

test('each segment goes to whoever speaks the most in it, numbered in order of appearance', () => {
  const turns = [
    { speaker: 'S7', startSec: 0, endSec: 10 },
    { speaker: 'S2', startSec: 10, endSec: 30 },
    { speaker: 'S7', startSec: 30, endSec: 40 }
  ]
  const segments = [
    { id: 1, startSec: 1, endSec: 9 },
    // 2 s with S7 and 13 s with S2: goes to S2.
    { id: 2, startSec: 8, endSec: 23 },
    { id: 3, startSec: 31, endSec: 39 },
    { id: 4, startSec: 50, endSec: 55 }
  ]
  assert.deepEqual(
    [...assignSpeakers(segments, turns)],
    [
      [1, '1'],
      [2, '2'],
      [3, '1']
    ]
  )
})

test('in a continued meeting, the participants of the new recording come after the previous ones', () => {
  const turns = [
    { speaker: 'S1', startSec: 300, endSec: 310 },
    { speaker: 'S0', startSec: 310, endSec: 320 }
  ]
  const segments = [
    { id: 10, startSec: 301, endSec: 309 },
    { id: 11, startSec: 311, endSec: 319 }
  ]
  assert.deepEqual([...assignSpeakers(segments, turns, 3)], [
    [10, '3'],
    [11, '4']
  ])
})

test('names given by the person replace the number', () => {
  assert.equal(speakerLabel('2', { '2': 'Ana' }), 'Ana')
  assert.equal(speakerLabel('3', { '2': 'Ana' }), 'Participant 3')
  assert.equal(speakerLabel(null, {}), 'Participants')
  assert.equal(speakerLabel('1', { '1': '  ' }), 'Participant 1')
})

test('the labels follow the interface on screen and are always English for the AI', () => {
  const segments: StoredSegment[] = [
    { channel: 'system', speaker: '1', startSec: 65, endSec: 70, text: 'Good morning.' },
    { channel: 'system', speaker: null, startSec: 80, endSec: 82, text: 'Hello.' },
    { channel: 'mic', startSec: 3, endSec: 5, text: 'Hi.' }
  ]
  setLocale('pt-BR')
  assert.equal(speakerLabel('3', {}), 'Participante 3')
  assert.equal(aiSpeakerLabel('3', {}), 'Participant 3')
  assert.equal(aiSpeakerLabel('3', { '3': 'Ana' }), 'Ana')
  assert.equal(aiSpeakerLabel(null, {}), 'Participants')
  assert.equal(transcriptText(segments), '[00:03] Você: Hi.\n[01:05] Participante 1: Good morning.\n[01:20] Participantes: Hello.')
  assert.equal(aiTranscriptText(segments), '[00:03] You: Hi.\n[01:05] Participant 1: Good morning.\n[01:20] Participants: Hello.')
})

test('whoever the AI recognized gets a name and fills in the empty participants', () => {
  const people = [
    { name: 'Antônio', label: 'Participant 1' },
    { name: 'Antonio', label: null },
    { name: 'Tali', label: 'Participants' }
  ]
  assert.deepEqual(mergeIdentified(people, { participants: null, speakerNames: {} }), {
    participants: 'Antônio, Tali',
    speakerNames: { '1': 'Antônio' }
  })
})

test('the recognized people do not override what the person or the calendar gave', () => {
  const people = [
    { name: 'Antônio', label: 'Participant 1' },
    // The Portuguese label is accepted too, in any case.
    { name: 'Bia', label: 'participante 2' }
  ]
  assert.deepEqual(mergeIdentified(people, { participants: 'Ana, Bia', speakerNames: { '1': 'Ana' } }), {
    participants: 'Ana, Bia',
    speakerNames: { '1': 'Ana', '2': 'Bia' }
  })
  assert.deepEqual(mergeIdentified([], { participants: '  ', speakerNames: {} }), { participants: null, speakerNames: {} })
})
