import assert from 'node:assert/strict'
import { test } from 'node:test'
import { eventDomains, folderFor, type FolderContext, type FolderHistoryItem } from '../src/shared/folder-match'
import { setLocale } from '../src/shared/i18n'
import type { CalendarEvent } from '../src/shared/types'

const folders = [
  { id: 1, name: 'Acme' },
  { id: 2, name: 'Personal' },
  { id: 3, name: 'BH' }
]
const context = (extra: Partial<FolderContext>): FolderContext => ({
  account: null,
  domains: [],
  title: '',
  participants: [],
  ...extra
})
const item = (folderId: number, extra: Partial<FolderHistoryItem> = {}): FolderHistoryItem => ({
  folderId,
  title: null,
  participants: null,
  account: null,
  domains: [],
  ...extra
})

test('folder by the name of the calendar account or of the domain', () => {
  assert.deepEqual(folderFor(context({ account: 'Acme' }), folders, []), { folderId: 1, reason: 'from the Acme calendar account' })
  assert.equal(folderFor(context({ account: 'Personal Google' }), folders, [])?.folderId, 2)
  // "Blue Harbor" by its initials.
  assert.equal(folderFor(context({ account: 'Blue Harbor' }), folders, [])?.folderId, 3)
  // Globex Software has no folder: none is chosen.
  assert.equal(folderFor(context({ account: 'Globex Software', domains: ['globexsoftware.com.br'] }), folders, []), null)
  // Without an account, by the domain.
  assert.deepEqual(folderFor(context({ domains: ['acme.com.br', 'initech.example'] }), folders, []), {
    folderId: 1,
    reason: 'from the domain acme.com.br'
  })
  assert.equal(folderFor(context({ domains: ['blueharbor.example'] }), [...folders, { id: 4, name: 'Blue Harbor' }], [])?.folderId, 4)
  // Two folders with the same account name: does not choose.
  assert.equal(folderFor(context({ account: 'Acme' }), [...folders, { id: 5, name: 'acme' }], []), null)
})

test('what the person did before beats the name: account, domain and title', () => {
  // Globex meetings moved to Acme take the next Globex one there.
  const globex = [item(1, { account: 'Globex Software' }), item(1, { account: 'Globex Software' }), item(2, { account: 'Globex Software' })]
  assert.deepEqual(folderFor(context({ account: 'Globex Software' }), folders, globex), {
    folderId: 1,
    reason: 'like the latest meetings from the Globex Software account'
  })
  // One meeting of the Acme account moved to BH: being the only one, it is the majority.
  assert.equal(folderFor(context({ account: 'Acme' }), folders, [item(3, { account: 'Acme' })])?.folderId, 3)
  // A tie between folders for the same account: falls back to the name.
  assert.equal(
    folderFor(context({ account: 'Acme' }), folders, [item(3, { account: 'Acme' }), item(2, { account: 'Acme' })])?.folderId,
    1
  )
  assert.deepEqual(folderFor(context({ domains: ['x-initech.example'] }), folders, [item(3, { domains: ['x-initech.example'] })]), {
    folderId: 3,
    reason: 'like the latest meetings with x-initech.example'
  })
  assert.deepEqual(folderFor(context({ title: '[Projeto Modernização] - Daily' }), folders, [item(3, { title: '[Projeto Modernizacao] - daily' })]), {
    folderId: 3,
    reason: 'like the last meeting with this title'
  })
  // A deleted folder does not count.
  assert.equal(folderFor(context({ account: 'Globex Software' }), folders, [item(9, { account: 'Globex Software' })]), null)
})

test('without an event: the people on the call who were already in the meetings of a folder', () => {
  const history = [
    item(3, { participants: 'Flávia Costa, Carla Dias, Tomás Rocha, Diego Rocha' }),
    item(1, { participants: 'Ana Souza, Reed Novak, Bruno Lima' }),
    item(1, { participants: 'Eddy Costa de Santana, Flo Gomes da Silva' })
  ]
  assert.deepEqual(folderFor(context({ participants: ['Ana Souza', 'Bruno Lima', 'Visitor'] }), folders, history), {
    folderId: 1,
    reason: '2 people on the call were in meetings in this folder'
  })
  // A single person is not enough.
  assert.equal(folderFor(context({ participants: ['Carla Dias', 'Visitor'] }), folders, history), null)
  // A tie between folders: does not choose.
  assert.equal(folderFor(context({ participants: ['Carla Dias', 'Tomás Rocha', 'Ana Souza', 'Bruno Lima'] }), folders, history), null)
})

test('event domains: the person\'s own first, then by number of guests', () => {
  const event: CalendarEvent = {
    id: 'globex',
    title: '[ACME <> GLOBEX] Presentation',
    start: 0,
    end: 1,
    calendar: 'Calendar',
    account: 'Acme',
    callLink: null,
    attendees: [
      { name: 'Ana', email: 't_ana.souza@acme.example', me: true },
      ...['a', 'b', 'c'].map((n) => ({ name: n, email: `${n}@GLOBEX.example`, me: false })),
      { name: 'Diego', email: 'diego@acme.example', me: false },
      { name: 'Room', email: 'no-email', me: false }
    ]
  }
  assert.deepEqual(eventDomains(event), ['acme.example', 'globex.example'])
  // Without the person in the invitation: by number of guests.
  assert.deepEqual(eventDomains({ ...event, attendees: event.attendees.filter((p) => !p.me) }), ['globex.example', 'acme.example'])
})

test('the reason follows the language of the interface', () => {
  setLocale('pt-BR')
  try {
    assert.equal(folderFor(context({ account: 'Acme' }), folders, [])?.reason, 'pela conta Acme da agenda')
  } finally {
    setLocale('en')
  }
})
