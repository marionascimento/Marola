import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { setLocale } from '../src/shared/i18n'
import {
  displayOwner,
  dueBucket,
  dueLabel,
  groupTasks,
  isMe,
  ownerPeople,
  resolveDue,
  sameTask,
  taskKind,
  taskPeople
} from '../src/shared/tasks'
import type { Task } from '../src/shared/types'

afterEach(() => setLocale('en'))

// Monday, October 26, 2026, 3 PM.
const MONDAY = new Date(2026, 9, 26, 15).getTime()

test('list by owner: mine, waiting on or to sort, also with the old "Você"', () => {
  assert.equal(taskKind('You'), 'mine')
  assert.equal(taskKind('Bruno and You'), 'mine')
  assert.equal(taskKind('you'), 'mine')
  assert.equal(taskKind('Você'), 'mine')
  assert.equal(taskKind('Bruno e Você'), 'mine')
  assert.equal(taskKind('voce'), 'mine')
  assert.equal(taskKind('Flávia'), 'follow')
  assert.equal(taskKind('Young'), 'follow')
  assert.equal(taskKind('Globex team'), 'follow')
  assert.equal(taskKind(null), 'triage')
  assert.equal(taskKind('  '), 'triage')
})

test('isMe and displayOwner in both languages', () => {
  for (const locale of ['en', 'pt-BR'] as const) {
    setLocale(locale)
    for (const name of ['You', ' you ', 'Você', 'voce']) assert.equal(isMe(name), true, `${name} (${locale})`)
    for (const name of ['Ana', 'Young', 'Ana and You', '']) assert.equal(isMe(name), false, `${name} (${locale})`)
  }
  setLocale('en')
  assert.equal(displayOwner('You'), 'You')
  assert.equal(displayOwner('Você'), 'You')
  assert.equal(displayOwner('Participante 2'), 'Participant 2')
  setLocale('pt-BR')
  assert.equal(displayOwner('You'), 'Você')
  assert.equal(displayOwner('Você'), 'Você')
  assert.equal(displayOwner('Ana, You'), 'Ana, Você')
  assert.equal(displayOwner('Participant 2'), 'Participante 2')
  assert.equal(displayOwner('Young'), 'Young')
  assert.equal(displayOwner(null), null)
})

test('the same task with different punctuation, accents or case', () => {
  assert.ok(sameTask('Send Flávia the three tables.', 'send flavia the three tables'))
  assert.ok(!sameTask('Send Flávia the three tables', 'Send Flávia the two tables'))
})

test('a due date as it was said becomes a date counted from the day of the meeting, in English', () => {
  assert.equal(resolveDue('today, after lunch', MONDAY), '2026-10-26')
  assert.equal(resolveDue('today or, at the latest, tomorrow', MONDAY), '2026-10-27')
  assert.equal(resolveDue('the day after tomorrow', MONDAY), '2026-10-28')
  assert.equal(resolveDue('by Wednesday', MONDAY), '2026-10-28')
  assert.equal(resolveDue('by Monday', MONDAY), '2026-11-02')
  assert.equal(resolveDue('next week', MONDAY), '2026-11-06')
  assert.equal(resolveDue('later this week', MONDAY), '2026-10-30')
  assert.equal(resolveDue('by the end of the week', MONDAY), '2026-10-30')
  assert.equal(resolveDue('by 10/30', MONDAY), '2026-10-30')
  assert.equal(resolveDue('by 1/15', MONDAY), '2027-01-15')
  assert.equal(resolveDue('at the next IT weekly', MONDAY), null)
  assert.equal(resolveDue(null, MONDAY), null)
})

test('a due date as it was said, in Portuguese, whatever the language of the interface', () => {
  for (const locale of ['pt-BR', 'en'] as const) {
    setLocale(locale)
    assert.equal(resolveDue('hoje, depois do almoço', MONDAY), '2026-10-26')
    assert.equal(resolveDue('hoje ou, no máximo, amanhã', MONDAY), '2026-10-27')
    assert.equal(resolveDue('depois de amanhã', MONDAY), '2026-10-28')
    assert.equal(resolveDue('até quarta', MONDAY), '2026-10-28')
    assert.equal(resolveDue('até segunda-feira', MONDAY), '2026-11-02')
    assert.equal(resolveDue('semana que vem', MONDAY), '2026-11-06')
    assert.equal(resolveDue('próxima semana', MONDAY), '2026-11-06')
    assert.equal(resolveDue('ainda esta semana', MONDAY), '2026-10-30')
    assert.equal(resolveDue('até 30/10', MONDAY), '2026-10-30')
    assert.equal(resolveDue('até 15/01', MONDAY), '2027-01-15')
    assert.equal(resolveDue('próxima semanal de TI', MONDAY), null)
  }
})

test('numeric dates: an ambiguous one and the label follow the language', () => {
  assert.equal(resolveDue('11/5', MONDAY), '2026-11-05')
  assert.equal(dueLabel('2026-10-28', MONDAY), '10/28')
  assert.equal(dueLabel('2027-01-15', MONDAY), '01/15/2027')
  setLocale('pt-BR')
  assert.equal(resolveDue('11/5', MONDAY), '2027-05-11')
  assert.equal(dueLabel('2026-10-28', MONDAY), '28/10')
  assert.equal(dueLabel('2027-01-15', MONDAY), '15/01/2027')
})

const task = (id: number, folderId: number | null, dueDate: string | null, status: Task['status'] = 'open'): Task => ({
  id,
  text: `Task ${id}`,
  owner: 'You',
  kind: 'mine',
  dueText: null,
  dueDate,
  status,
  meetingId: 1,
  meetingTitle: 'Meeting',
  meetingStartedAt: MONDAY,
  folderId,
  createdAt: MONDAY,
  doneAt: null
})

test('due date groups: overdue, this week (until Sunday), later, no due date and done', () => {
  const wednesday = new Date(2026, 9, 28, 9).getTime()
  assert.equal(dueBucket(task(1, null, '2026-10-27'), wednesday), 'overdue')
  assert.equal(dueBucket(task(1, null, '2026-10-28'), wednesday), 'week')
  assert.equal(dueBucket(task(1, null, '2026-11-01'), wednesday), 'week')
  assert.equal(dueBucket(task(1, null, '2026-11-02'), wednesday), 'later')
  assert.equal(dueBucket(task(1, null, null), wednesday), 'none')
  assert.equal(dueBucket(task(1, null, '2026-10-27', 'done'), wednesday), 'closed')
})

test('folders in the order of the sidebar, "No folder" last, only the groups with tasks', () => {
  const groups = groupTasks(
    [task(1, null, null), task(2, 7, '2026-10-20'), task(3, 7, null), task(4, 9, null, 'done')],
    [
      { id: 7, name: 'Acme' },
      { id: 8, name: 'Personal' },
      { id: 9, name: 'Zeta' }
    ],
    MONDAY
  )
  assert.deepEqual(
    groups.map((group) => [group.name, group.open, group.buckets.map((bucket) => bucket.bucket)]),
    [
      ['Acme', 2, ['overdue', 'none']],
      ['Zeta', 0, ['closed']],
      ['No folder', 1, ['none']]
    ]
  )
})

test('people in an owner: each name counts, "You" does not', () => {
  assert.deepEqual(ownerPeople('Ana Souza and Bruno Lima'), ['Ana Souza', 'Bruno Lima'])
  assert.deepEqual(ownerPeople('Ana Souza e Bruno Lima'), ['Ana Souza', 'Bruno Lima'])
  assert.deepEqual(ownerPeople('Bruno and You'), ['Bruno'])
  assert.deepEqual(ownerPeople('Bruno e Você'), ['Bruno'])
  assert.deepEqual(ownerPeople('Ana, Bruno and  Carla'), ['Ana', 'Bruno', 'Carla'])
  assert.deepEqual(ownerPeople('Globex team'), ['Globex team'])
  // "e" and "and" inside a name do not split it.
  assert.deepEqual(ownerPeople('Emanuel'), ['Emanuel'])
  assert.deepEqual(ownerPeople('Fernando Andrade'), ['Fernando Andrade'])
  assert.deepEqual(ownerPeople('You'), [])
  assert.deepEqual(ownerPeople('Você'), [])
  assert.deepEqual(ownerPeople(null), [])
})

test('filter by person: accents do not separate, a first name only joins in the same folder', () => {
  const owned = (id: number, folderId: number | null, owner: string): Task => ({ ...task(id, folderId, null), owner, kind: 'follow' })
  const people = taskPeople([
    owned(1, 5, 'Flávia Costa'),
    owned(2, 5, 'Flávia'),
    owned(3, 7, 'Flávia'),
    owned(4, 5, 'Flávia Costa and Bruno Lima'),
    owned(5, 5, 'Luís'),
    owned(6, 5, 'Luis'),
    owned(7, 5, 'Luís'),
    owned(8, 6, 'Diego and You'),
    owned(9, 5, 'Ana Souza'),
    owned(10, 5, 'Ana Rocha'),
    owned(11, 5, 'Ana')
  ])
  const keys = (id: number): string[] => people.get(id)!.map((person) => person.key)
  assert.deepEqual(keys(2), ['flavia costa'])
  assert.deepEqual(people.get(2)![0].name, 'Flávia Costa')
  // Another folder: it may be another Flávia.
  assert.deepEqual(keys(3), ['flavia'])
  assert.deepEqual(keys(4), ['flavia costa', 'bruno lima'])
  assert.deepEqual(people.get(6)!, [{ key: 'luis', name: 'Luís' }])
  assert.deepEqual(keys(8), ['diego'])
  // Two Anas with a last name in the folder: "Ana" stays on its own.
  assert.deepEqual(keys(11), ['ana'])
})
