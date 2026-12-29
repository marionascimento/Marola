import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compareCalls, teamsCallName } from '../src/shared/call-switch'
import type { MeetSample } from '../src/shared/meet'

// Samples like the ones the tile reader logs (Teams tab in Chrome), with the time of day in seconds.
const at = (clock: string): number => {
  const [h, m, s] = clock.split(':').map(Number)
  return h * 3600 + m * 60 + s
}
const teams = (clock: string, title: string, people: string[] = []): MeetSample => ({
  atSec: at(clock),
  snapshot: {
    title: `${title} | Microsoft Teams`,
    url: 'https://teams.cloud.microsoft/',
    participants: people.map((name) => ({ name, speaking: false }))
  }
})
const meet = (clock: string, code: string, people: string[]): MeetSample => ({
  atSec: at(clock),
  snapshot: {
    title: `Meet - ${code}`,
    url: `https://meet.google.com/${code}`,
    participants: people.map((name) => ({ name, speaking: false }))
  }
})

test('call name in the Teams title: only on the call screens', () => {
  assert.equal(teamsCallName('(4) Chat | Ingresso na reunião | Roadmap | Microsoft Teams'), 'Roadmap')
  assert.equal(
    teamsCallName('(3) Chat | Modo de exibição compacto da reunião | Platform Governance | Weekly Sync | Microsoft Teams'),
    'Platform Governance | Weekly Sync'
  )
  // In the middle of the call, with the tiles visible, the tab shows a chat.
  assert.equal(teamsCallName('(2) Chat | Diego Rocha | Microsoft Teams'), null)
  assert.equal(teamsCallName('(3) Calendar | Microsoft Teams'), null)
  assert.equal(teamsCallName('Meet - abc-defg-hij'), null)
})

test('call name in the Teams title, in English', () => {
  assert.equal(teamsCallName('(4) Chat | Meeting join | Roadmap | Microsoft Teams'), 'Roadmap')
  assert.equal(
    teamsCallName('(3) Chat | Meeting compact view | Platform Governance | Weekly Sync | Microsoft Teams'),
    'Platform Governance | Weekly Sync'
  )
  const samples = [
    teams('10:00:00', 'Chat | Meeting compact view | Scope'),
    teams('10:30:05', 'Chat | Meeting join | Roadmap')
  ]
  assert.equal(compareCalls(samples, at('10:30:00')).verdict, 'different')
})

test('left one call and joined another from the chat', () => {
  const scope = '[Important] Scope - Front end of the Grants Tool'
  const before = [
    teams('12:59:54', `(4) Chat | Ingresso na reunião | ${scope}`),
    teams('12:59:56', `(4) Chat | Modo de exibição compacto da reunião | ${scope}`, ['Bruno Lima']),
    teams('13:00:02', `(4) Chat | ${scope}`, ['Diego Rocha de Andrade Neto', 'CARLA DIAS MOTA', 'Bruno Lima']),
    teams('13:01:50', `(4) Chat | ${scope}`, ['CARLA DIAS MOTA', 'Bruno Lima']),
    teams('13:02:14', `(4) Chat | ${scope}`)
  ]
  const left = at('13:02:14')
  // Right after the microphone comes back, with nothing from the new call yet: no way to tell.
  assert.equal(compareCalls(before, left).verdict, 'unknown')
  // The join screen of the new call is enough.
  const preJoin = [...before, teams('13:02:17', '(4) Chat | Ingresso na reunião | Roadmap')]
  assert.deepEqual(compareCalls(preJoin, left), { verdict: 'different', reason: `from "${scope}" to "Roadmap"` })
  const joined = [...preJoin, teams('13:02:21', '(4) Chat | Roadmap', ['Eddy Vieira da Silva', 'Flo Gomes da Silva'])]
  assert.equal(compareCalls(joined, left).verdict, 'different')
})

test('left one call and joined another from the calendar', () => {
  const overview = 'Portal/Billing - Architecture Overview / Security / Privacy'
  const webservice = 'Web Service Alignment Meeting - Documents'
  const samples = [
    teams('13:02:38', `(4) Chat | Ingresso na reunião | ${overview}`),
    teams('13:02:40', `(4) Chat | ${overview}`, ['Bruno Rocha Ferreira de Lima', 'Carlos Bruno Lima de Campos']),
    teams('13:03:56', `(3) Chat | ${overview}`),
    teams('13:03:58', '(3) Calendar'),
    teams('13:04:02', `(3) Calendar | Ingresso na reunião | ${webservice}`),
    teams('13:04:05', `(3) Calendar | ${webservice}`, ['Diego Rocha da Silva', 'Eddy Mota', 'Flo Gomes da Silva'])
  ]
  assert.equal(compareCalls(samples, at('13:03:56')).verdict, 'different')
})

test('left a group chat call and joined a scheduled one', () => {
  const group = 'Diego Rocha da Silva, Flo Gomes da Silva, Eddy Mota'
  const samples = [
    teams('14:06:53', `(3) Chat | Modo de exibição compacto da reunião | ${group}`, ['Flo Gomes da Silva']),
    teams('14:07:13', `(4) Chat | ${group}`, ['Flo Gomes da Silva', 'Diego Rocha da Silva']),
    teams('14:07:46', `(6) Chat | ${group}`),
    teams('14:07:49', '(5) Chat | Ana Souza'),
    teams('14:07:52', '(5) Chat | Ingresso na reunião | [ACME DIGITAL] Acme Portal - Internal demo of the Contract Cancellation Form v2')
  ]
  assert.equal(compareCalls(samples, at('14:07:46')).verdict, 'different')
})

test('the same call: joining it again, or a headset change with the same people', () => {
  const scope = '[Important] Scope - Front end of the Grants Tool'
  const before = [
    teams('12:46:34', `(1) Chat | Modo de exibição compacto da reunião | ${scope}`, ['Bruno Dias Lima']),
    // A chat opened in the middle of the call, with the tiles: not the name of the call.
    teams('12:47:16', '(2) Chat | CARLA DIAS MOTA', ['Diego Rocha de Andrade Neto'])
  ]
  const rejoin = [...before, teams('12:47:45', `(1) Chat | Ingresso na reunião | ${scope}`)]
  assert.equal(compareCalls(rejoin, at('12:47:30')).verdict, 'same')
  // No call screen afterwards, only the tiles: the same people.
  const sameTiles = [...before, teams('12:47:50', '(2) Chat | CARLA DIAS MOTA', ['Bruno Dias Lima'])]
  assert.equal(compareCalls(sameTiles, at('12:47:30')).verdict, 'same')
  const otherTiles = [...before, teams('12:47:50', '(2) Chat | CARLA DIAS MOTA', ['Reed Novak'])]
  assert.equal(compareCalls(otherTiles, at('12:47:30')).verdict, 'different')
})

test('Meet by room code; without tiles (Teams or Zoom desktop apps), no way to tell', () => {
  const before = [meet('10:00:00', 'abc-defg-hij', ['Eddy', 'Flo'])]
  assert.equal(compareCalls([...before, meet('10:05:03', 'abc-defg-hij', ['Eddy'])], at('10:05:00')).verdict, 'same')
  // Another room, even with the same person.
  assert.deepEqual(compareCalls([...before, meet('10:05:03', 'xyz-wxyz-xyz', ['Eddy'])], at('10:05:00')), {
    verdict: 'different',
    reason: 'another link'
  })
  assert.equal(compareCalls([], at('10:05:00')).verdict, 'unknown')
  assert.equal(compareCalls([...before, { atSec: at('10:05:02'), snapshot: null }], at('10:05:00')).verdict, 'unknown')
})
