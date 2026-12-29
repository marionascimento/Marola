import assert from 'node:assert/strict'
import { test } from 'node:test'
import { meetParticipants, meetTitle, speakerNamesFromMeet, speakersFromMeet, withoutSelf, type MeetSample } from '../src/shared/meet'

const sample = (atSec: number, speaking: string[], people = ['Ana', 'Bruno']): MeetSample => ({
  atSec,
  snapshot: { title: 'Meet - abc-defg-hij', participants: people.map((name) => ({ name, speaking: speaking.includes(name) })) }
})

test('call title from the tab, without the room code', () => {
  assert.equal(meetTitle('Meet - Team daily'), 'Team daily')
  assert.equal(meetTitle('Meet – Alignment | Projects'), 'Alignment | Projects')
  assert.equal(meetTitle('Meet - abc-defg-hij'), null)
  assert.equal(meetTitle('Google Meet'), null)
  assert.equal(meetTitle(null), null)
})

test('each voice goes to whoever was speaking in Meet during its segments', () => {
  // Ana speaks from 0 to 10 s, Bruno from 10 to 20 s, nobody from 20 to 25 s; the tab goes away at 25 s.
  const samples = [sample(0, ['Ana']), sample(10, ['Bruno']), sample(20, []), { atSec: 25, snapshot: null }]
  const segments = [
    { id: 1, startSec: 1, endSec: 8, speaker: '1' },
    // Starts at the end of Ana's speech, but most of it is Bruno's.
    { id: 2, startSec: 9, endSec: 19, speaker: '2' },
    { id: 3, startSec: 21, endSec: 24, speaker: '3' },
    { id: 4, startSec: 30, endSec: 32, speaker: '4' }
  ]
  assert.deepEqual(speakerNamesFromMeet(segments, samples), { '1': 'Ana', '2': 'Bruno' })
  assert.deepEqual(meetParticipants(samples), ['Ana', 'Bruno'])
})

test('without a clear majority, the voice stays unnamed', () => {
  const samples = [sample(0, ['Ana', 'Bruno']), sample(10, [])]
  assert.deepEqual(speakerNamesFromMeet([{ id: 1, startSec: 0, endSec: 10, speaker: '1' }], samples), {})
})

test('in a two-person call, every voice is the other participant\'s', () => {
  const samples = [sample(0, [], ['Antônio']), sample(30, [], ['Antônio'])]
  const segments = [
    { id: 1, startSec: 2, endSec: 5, speaker: '1' },
    { id: 2, startSec: 6, endSec: 9, speaker: '2' }
  ]
  assert.deepEqual(speakerNamesFromMeet(segments, samples), { '1': 'Antônio', '2': 'Antônio' })
})

test('without diarization, Meet separates the voices and names them', () => {
  const samples = [sample(0, ['Bruno']), sample(10, ['Ana']), sample(20, ['Bruno']), sample(30, [])]
  const segments = [
    { id: 7, startSec: 1, endSec: 9, speaker: null },
    { id: 8, startSec: 11, endSec: 19, speaker: null },
    { id: 9, startSec: 21, endSec: 25, speaker: null }
  ]
  const { speakers, names } = speakersFromMeet(segments, samples)
  assert.deepEqual([...speakers], [[7, '1'], [8, '2'], [9, '1']])
  assert.deepEqual(names, { '1': 'Bruno', '2': 'Ana' })
})

test('without diarization, in a continued meeting, the Meet numbering starts after the previous one', () => {
  const samples = [sample(300, ['Ana']), sample(310, [])]
  const { speakers, names } = speakersFromMeet([{ id: 20, startSec: 301, endSec: 308, speaker: null }], samples, 3)
  assert.deepEqual([...speakers], [[20, '3']])
  assert.deepEqual(names, { '3': 'Ana' })
})

test('the person\'s own Teams tile is removed by the name of the Mac account', () => {
  const snapshot = {
    title: 'Chat | Project decisions (External) | Microsoft Teams',
    participants: ['Ana Lima de Souza', 'Carla Dias', 'Ana Rocha'].map((name) => ({ name, speaking: false }))
  }
  const names = (ownName: string): string[] => withoutSelf(snapshot, ownName).participants.map((p) => p.name)
  assert.deepEqual(names('Ana Souza'), ['Carla Dias', 'Ana Rocha'])
  // A first name alone (account without a last name) removes nobody: it would catch a namesake.
  assert.deepEqual(names('ana'), ['Ana Lima de Souza', 'Carla Dias', 'Ana Rocha'])
  assert.deepEqual(names(''), ['Ana Lima de Souza', 'Carla Dias', 'Ana Rocha'])
})
