import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { after, test } from 'node:test'
import { setLocale } from '../src/shared/i18n'
import { MeetingStore } from '../src/main/storage/meeting-store'
import type { ActionItem, MeetingNotes } from '../src/shared/types'

const dir = mkdtempSync(path.join(os.tmpdir(), 'marola-store-'))
const stores: MeetingStore[] = []
after(() => {
  // Windows does not delete the file of an open database, as the ones of a failed test.
  for (const store of stores) {
    try {
      store.close()
    } catch {
      // closed by the test
    }
  }
  rmSync(dir, { recursive: true, force: true })
})

function openStore(file = path.join(dir, `${Math.random().toString(36).slice(2)}.db`)): MeetingStore {
  const store = new MeetingStore(file)
  stores.push(store)
  return store
}

// Monday, October 26, 2026, 3 PM.
const MONDAY = new Date(2026, 9, 26, 15).getTime()

function notes(actionItems: ActionItem[]): MeetingNotes {
  return { title: 'Job promotion', summary: 'Summary.', sections: [], decisions: [], actionItems }
}

test('folders: record into and move to a folder, list by folder and delete without losing the meetings', () => {
  const store = openStore()
  const folder = store.createFolder({ name: 'Architecture', description: 'Alignment meetings', icon: 'kanban', color: 'purple' })
  const inFolder = store.createMeeting(1000, null, 'general', 'Inside', folder.id)
  const outside = store.createMeeting(2000, null, 'general', 'Outside')
  assert.deepEqual(
    store.listMeetings(undefined, folder.id).map((meeting) => meeting.id),
    [inFolder]
  )
  store.setFolder(outside, folder.id)
  assert.equal(store.listFolders()[0].meetings, 2)
  assert.equal(store.getMeeting(outside).folderId, folder.id)

  store.addChat({ folderId: folder.id }, 'user', 'What is still pending?')
  assert.equal(store.listChat({ folderId: folder.id }).length, 1)
  assert.equal(store.listChat(null).length, 0)

  store.deleteFolder(folder.id)
  assert.equal(store.listFolders().length, 0)
  assert.equal(store.getMeeting(inFolder).folderId, null)
  assert.equal(store.listMeetings().length, 2)
  store.close()
})

test('meeting list: no folder and date range in the SQL, before the limit (also when searching)', () => {
  const store = openStore()
  const folder = store.createFolder({ name: 'Acme', description: '', icon: 'folder', color: 'graphite' })
  const day = (month: number, date: number, hour = 10): number => new Date(2026, month - 1, date, hour).getTime()
  // The most recent ones are in the folder; those without one are older. Filtered after the limit,
  // "no folder" with a limit of 2 would only get the ones in the folder and come back empty.
  const recent = [1, 2, 3].map((date) => store.createMeeting(day(11, date), null, 'general', `Recent ${date}`, folder.id))
  const september = store.createMeeting(day(9, 15), null, 'general', 'September without a folder')
  const august = store.createMeeting(day(8, 31, 23), null, 'general', 'August without a folder')
  const filedSeptember = store.createMeeting(day(9, 20), null, 'general', 'September in the folder', folder.id)
  const ids = (list: { id: number }[]): number[] => list.map((meeting) => meeting.id)

  assert.deepEqual(ids(store.listMeetings(undefined, { folderId: null, limit: 2 })), [september, august])
  const inSeptember = { since: day(9, 1, 0), until: day(10, 1, 0) - 1 }
  assert.deepEqual(ids(store.listMeetings(undefined, { ...inSeptember, limit: 2 })), [filedSeptember, september])
  assert.deepEqual(ids(store.listMeetings(undefined, { ...inSeptember, folderId: null })), [september])
  assert.deepEqual(ids(store.listMeetings(undefined, { ...inSeptember, folderId: folder.id })), [filedSeptember])
  assert.deepEqual(ids(store.listMeetings(undefined, { until: day(8, 31, 23) })), [august])
  // The short form (only the folder id) works too.
  assert.deepEqual(ids(store.listMeetings(undefined, folder.id)), [...recent].reverse().concat(filedSeptember))

  for (const id of [...recent, september, filedSeptember]) {
    store.addSegment(id, 'system', { startSec: 0, endSec: 2, text: 'We still have to close the café budget.' })
  }
  assert.deepEqual(ids(store.listMeetings('cafe', { folderId: null, limit: 1 })), [september])
  assert.deepEqual(ids(store.listMeetings('cafe', { ...inSeptember, folderId: folder.id })), [filedSeptember])
  assert.equal(store.listMeetings('cafe', { folderId: null })[0].match, 'We still have to close the [café] budget.')
  assert.equal(store.listMeetings('cafe', folder.id).length, 4)
  store.close()
})

test('templates: edit and restore a built-in one, create and delete one of the person\'s', () => {
  const store = openStore()
  store.saveTemplate({ id: 'daily', name: 'Team daily', icon: 'calendar-check', context: 'One section per person.', sections: [] })
  assert.equal(store.listTemplates().find((template) => template.id === 'daily')?.modified, true)
  store.restoreTemplate('daily')
  assert.equal(store.listTemplates().find((template) => template.id === 'daily')?.name, 'Daily')

  const mine = store.saveTemplate({
    name: 'Committee',
    icon: 'hash',
    context: 'Committee meeting.',
    sections: [{ title: 'Decisions', instructions: 'Each one with the reason.' }]
  })
  assert.deepEqual(store.listTemplates().find((template) => template.id === mine.id)?.sections, [
    { title: 'Decisions', instructions: 'Each one with the reason.' }
  ])
  const meeting = store.createMeeting(1000, null, mine.id)
  assert.equal(store.listTemplates().find((template) => template.id === mine.id)?.uses, 1)
  assert.throws(() => store.deleteTemplate('general'))
  store.deleteTemplate(mine.id)
  assert.equal(store.getMeeting(meeting).template, 'general')
  assert.equal(store.listTemplates().some((template) => template.id === mine.id), false)
  store.close()
})

test('tasks: the action items of the notes become tasks, and writing the notes again does not undo what the person marked', () => {
  const store = openStore()
  const folder = store.createFolder({ name: 'Acme', description: '', icon: 'folder', color: 'graphite' })
  const meeting = store.createMeeting(MONDAY, null, 'general', null, folder.id)
  store.saveNotes(
    meeting,
    notes([
      { task: 'Send Flávia the three final tables', owner: 'You', due: null },
      { task: 'Review the job code', owner: 'Flávia', due: 'tomorrow' },
      { task: 'Evaluate SQLite in the local environment', owner: null, due: null }
    ])
  )
  const first = store.listTasks()
  assert.deepEqual(
    first.map((task) => [task.kind, task.dueDate, task.folderId, task.meetingTitle]),
    [
      ['follow', '2026-10-27', folder.id, 'Job promotion'],
      ['mine', null, folder.id, 'Job promotion'],
      ['triage', null, folder.id, 'Job promotion']
    ]
  )
  const [flavia, mine, triage] = first
  store.updateTask(mine.id, { status: 'done' })
  store.updateTask(triage.id, { kind: 'mine' })

  // Notes written again: mine (done) comes back with other punctuation, Flávia's gets another due date,
  // the one to sort is gone from the notes and a new one comes in.
  store.saveNotes(
    meeting,
    notes([
      { task: 'send Flavia the three final tables.', owner: 'You', due: null },
      { task: 'Review the job code', owner: 'Flávia', due: 'by Wednesday', dueDate: '2026-10-28' },
      { task: 'Review the contract', owner: 'Bruno and You', due: 'Friday' }
    ])
  )
  const all = store.listTasks({ status: 'all' })
  assert.equal(all.length, 4)
  assert.equal(store.getTask(mine.id).status, 'done')
  assert.ok(store.getTask(mine.id).doneAt)
  assert.equal(store.getTask(flavia.id).dueDate, '2026-10-28')
  assert.equal(store.getTask(triage.id).kind, 'mine')
  assert.deepEqual(
    store.listTasks({ kind: 'mine' }).map((task) => [task.text, task.dueDate]),
    [
      ['Review the contract', '2026-10-30'],
      ['Evaluate SQLite in the local environment', null]
    ]
  )
  assert.equal(store.openTaskCount('mine'), 2)

  // Changing the owner works out the list again; changing the date clears the due date as it was said.
  const edited = store.updateTask(flavia.id, { owner: 'You', dueDate: '2026-11-03' })
  assert.deepEqual([edited.kind, edited.dueDate, edited.dueText], ['mine', '2026-11-03', null])
  assert.equal(store.updateTask(mine.id, { status: 'open' }).doneAt, null)

  // Created by hand: standalone in a folder, without a folder or linked to a meeting.
  const loose = store.createTask({ text: 'Ask for access to the wiki', kind: 'follow', owner: 'Diego', folderId: folder.id })
  const noFolder = store.createTask({ text: 'Pay the accountant', kind: 'mine', dueDate: '2026-10-29' })
  assert.equal(loose.folderId, folder.id)
  assert.equal(noFolder.folderId, null)
  assert.deepEqual(
    store.listTasks({ folderId: null }).map((task) => task.id),
    [noFolder.id]
  )
  assert.equal(store.listTasks({ folderId: folder.id }).length, 5)
  assert.equal(store.listTasks({ meetingId: meeting }).length, 4)

  // In bulk: all or none (an id that does not exist undoes the others), and undo opens them again.
  const batch = [loose.id, noFolder.id]
  assert.throws(() => store.updateTasks([...batch, 9999], { status: 'done' }), /9999/)
  assert.deepEqual(batch.map((id) => store.getTask(id).status), ['open', 'open'])
  const done = store.updateTasks(batch, { status: 'done' })
  assert.deepEqual(done.map((task) => [task.id, task.status, task.doneAt !== null]), [
    [loose.id, 'done', true],
    [noFolder.id, 'done', true]
  ])
  assert.deepEqual(store.updateTasks(batch, { status: 'open' }).map((task) => [task.status, task.doneAt]), [
    ['open', null],
    ['open', null]
  ])

  // Deleting the meeting takes its tasks along; the standalone ones stay.
  store.deleteMeeting(meeting)
  assert.deepEqual(
    store
      .listTasks({ status: 'all' })
      .map((task) => task.id)
      .sort(),
    [loose.id, noFolder.id].sort()
  )
  store.close()
})

test('tasks: older notes become tasks only once', () => {
  const file = path.join(dir, 'backfill.db')
  const store = openStore(file)
  const meeting = store.createMeeting(MONDAY)
  store.saveNotes(meeting, notes([{ task: 'Marcar a reunião de produção', owner: 'Você', due: 'próxima semana' }]))
  store.close()
  // Like a database from before tasks existed: none of them and no backfill mark.
  const raw = new DatabaseSync(file)
  raw.exec("delete from tasks; delete from settings where key = 'tasksBackfilled';")
  raw.close()

  const reopened = openStore(file)
  assert.deepEqual(
    reopened.listTasks().map((task) => [task.text, task.kind, task.dueDate]),
    [['Marcar a reunião de produção', 'mine', '2026-11-06']]
  )
  reopened.close()
  const again = openStore(file)
  assert.equal(again.listTasks().length, 1)
  again.close()
})

test('folder suggestion: only for a meeting without a folder; accepting moves it and dismissing clears it', () => {
  const store = openStore()
  const folder = store.createFolder({ name: 'Acme', description: '', icon: 'folder', color: 'graphite' })
  const other = store.createFolder({ name: 'Personal', description: '', icon: 'folder', color: 'graphite' })
  const accepted = store.createMeeting(MONDAY)
  const dismissed = store.createMeeting(MONDAY)
  const filed = store.createMeeting(MONDAY, null, 'general', null, other.id)

  store.setSuggestedFolder(accepted, folder.id)
  store.setSuggestedFolder(dismissed, folder.id)
  store.setSuggestedFolder(filed, folder.id)
  assert.equal(store.getMeeting(accepted).suggestedFolderId, folder.id)
  assert.equal(store.listMeetings().find((meeting) => meeting.id === dismissed)?.suggestedFolderId, folder.id)
  assert.equal(store.getMeeting(filed).suggestedFolderId, null)

  store.acceptSuggestedFolder(accepted)
  assert.deepEqual([store.getMeeting(accepted).folderId, store.getMeeting(accepted).suggestedFolderId], [folder.id, null])
  store.dismissSuggestedFolder(dismissed)
  assert.deepEqual([store.getMeeting(dismissed).folderId, store.getMeeting(dismissed).suggestedFolderId], [null, null])
  store.close()
})

test('meeting origin: account and domains of the event stored to choose the folder of the next ones', () => {
  const store = openStore()
  const folder = store.createFolder({ name: 'BH', description: '', icon: 'folder', color: 'blue' })
  // With the event from the start.
  store.createMeeting(1000, null, 'general', 'Program', folder.id, { account: 'Blue Harbor', domains: ['blueharbor.example', 'initech.example'] })
  const later = store.createMeeting(2000, 'Ana', 'general', 'Daily', null)
  const loose = store.createMeeting(3000, null, 'general', 'Loose', null, { account: 'Acme', domains: [] })
  // Got the event during the recording and was moved to the folder.
  store.setOrigin(later, { account: 'Globex Software', domains: ['globex.example'] })
  store.setFolder(later, folder.id)
  assert.deepEqual(store.folderHistory(), [
    { folderId: folder.id, title: 'Daily', participants: 'Ana', account: 'Globex Software', domains: ['globex.example'] },
    { folderId: folder.id, title: 'Program', participants: null, account: 'Blue Harbor', domains: ['blueharbor.example', 'initech.example'] }
  ])
  // The loose one stays out of the history (no folder), but its origin is already stored: once in a
  // folder, it goes in with the account and no domains.
  store.setFolder(loose, folder.id)
  assert.deepEqual(store.folderHistory()[0], { folderId: folder.id, title: 'Loose', participants: null, account: 'Acme', domains: [] })
  assert.equal(store.folderHistory().length, 3)
  store.close()
})

test('dictation: settings with defaults and a history of the last 50', () => {
  const store = openStore()
  assert.deepEqual(store.getSettings().dictation, {
    enabled: false,
    key: 'fn',
    dictionary: '',
    styles: { email: 'formal', work_chat: 'casual', personal_chat: 'casual', other: 'formal' },
    screenContext: true,
    autoLearn: true,
    sounds: false,
    muteAudio: true
  })
  store.setDictation({ screenContext: false, autoLearn: false, sounds: true, muteAudio: false })
  assert.deepEqual(
    (({ screenContext, autoLearn, sounds, muteAudio }) => ({ screenContext, autoLearn, sounds, muteAudio }))(store.getSettings().dictation),
    { screenContext: false, autoLearn: false, sounds: true, muteAudio: false }
  )
  store.setDictation({ enabled: true, key: 'rightOption', dictionary: ' Coolify\n', styles: { email: 'casual' } as never })
  const changed = store.getSettings().dictation
  assert.equal(changed.enabled, true)
  assert.equal(changed.key, 'rightOption')
  assert.equal(changed.dictionary, 'Coolify')
  // A missing style gets the default.
  assert.deepEqual(changed.styles, { email: 'casual', work_chat: 'casual', personal_chat: 'casual', other: 'formal' })
  store.setDictation({ enabled: false, key: 'fn' })
  assert.equal(store.getSettings().dictation.enabled, false)
  assert.equal(store.getSettings().dictation.key, 'fn')

  for (let index = 1; index <= 52; index++) {
    store.addDictation({ createdAt: index, appName: 'Mail', category: 'email', text: `dictation ${index}`, status: 'pasted' })
  }
  store.addDictation({ createdAt: 53, appName: null, category: 'other', text: 'no field', status: 'copied' })
  const history = store.listDictations()
  assert.equal(history.length, 50)
  assert.deepEqual(
    { ...history[0], id: 0 },
    { id: 0, createdAt: 53, appName: null, category: 'other', text: 'no field', status: 'copied' }
  )
  assert.equal(history.at(-1)?.text, 'dictation 4')
  // The menu bar icon only copies the last one.
  assert.deepEqual(store.listDictations(1).map((entry) => entry.text), ['no field'])
  store.deleteDictation(history[0].id)
  assert.deepEqual(store.listDictations(1).map((entry) => entry.text), ['dictation 52'])
})

test('language, notes language and AI settings: defaults, round trip and back to the default', () => {
  const file = path.join(dir, 'settings.db')
  const store = openStore(file)
  const initial = store.getSettings()
  assert.equal(initial.language, 'system')
  assert.equal(initial.notesLanguage, 'meeting')
  assert.deepEqual(initial.ai, {
    provider: 'claude-code',
    models: {},
    openaiBaseUrl: null,
    keys: { anthropic: false, openai: false }
  })

  store.setLanguage('pt-BR')
  store.setNotesLanguage('en')
  store.setAi({ provider: 'openai', model: { provider: 'openai', model: ' local-model ' }, openaiBaseUrl: ' http://localhost:11434/v1 ' })
  store.setAi({ model: { provider: 'codex', model: 'codex-model' } })
  store.close()
  const reopened = openStore(file)
  const saved = reopened.getSettings()
  assert.equal(saved.language, 'pt-BR')
  assert.equal(saved.notesLanguage, 'en')
  assert.deepEqual(saved.ai, {
    provider: 'openai',
    models: { openai: 'local-model', codex: 'codex-model' },
    openaiBaseUrl: 'http://localhost:11434/v1',
    keys: { anthropic: false, openai: false }
  })

  reopened.setLanguage('system')
  reopened.setNotesLanguage('meeting')
  reopened.setAi({ provider: 'claude-code', model: { provider: 'openai', model: null }, openaiBaseUrl: null })
  reopened.setAi({ model: { provider: 'codex', model: '  ' } })
  assert.deepEqual(reopened.getSettings(), initial)
  reopened.close()
})

test('AI keys: the settings only say whether one is saved, never the key', () => {
  const store = openStore()
  store.setEncryptedAiKey('anthropic', 'ENCRYPTED-VALUE')
  const settings = store.getSettings()
  assert.deepEqual(settings.ai.keys, { anthropic: true, openai: false })
  assert.doesNotMatch(JSON.stringify(settings), /ENCRYPTED-VALUE/)
  assert.equal(store.encryptedAiKey('anthropic'), 'ENCRYPTED-VALUE')
  assert.equal(store.encryptedAiKey('openai'), null)
  store.setEncryptedAiKey('anthropic', null)
  assert.deepEqual(store.getSettings().ai.keys, { anthropic: false, openai: false })
  store.close()
})

test('migration: the old template ids and folder colors become the English ones', () => {
  const file = path.join(dir, 'old-ids.db')
  const store = openStore(file)
  const templates = { geral: 'general', daily: 'daily', 'um-a-um': 'one-on-one', cliente: 'client', projeto: 'project', entrevista: 'interview', c1: 'c1' }
  const colors = { grafite: 'graphite', coral: 'coral', azul: 'blue', verde: 'green', roxo: 'purple', ambar: 'amber' }
  const meetings = Object.keys(templates).map((id) => store.createMeeting(MONDAY, null, id))
  const folders = Object.keys(colors).map((name) => store.createFolder({ name, description: '', icon: 'folder', color: 'graphite' }).id)
  store.saveTemplate({ id: 'cliente', name: 'My client template', icon: 'hash', context: 'Edited.', sections: [] })
  store.saveTemplate({ id: 'c1', name: 'Committee', icon: 'hash', context: 'Mine.', sections: [] })
  store.close()
  // The last version before the English ids.
  const raw = new DatabaseSync(file)
  raw.exec('update folders set color = name; pragma user_version = 10;')
  raw.close()

  const migrated = openStore(file)
  assert.deepEqual(meetings.map((id) => migrated.getMeeting(id).template), Object.values(templates))
  assert.deepEqual(folders.map((id) => migrated.getFolder(id).color), Object.values(colors))
  const list = migrated.listTemplates()
  const client = list.find((template) => template.id === 'client')!
  assert.deepEqual([client.name, client.builtin, client.modified, client.uses], ['My client template', true, true, 1])
  assert.deepEqual(list.filter((template) => !template.builtin).map((template) => template.id), ['c1'])
  migrated.close()
})

test('built-in templates come in the language of the interface, and an edited one stays as written', () => {
  const store = openStore()
  store.saveTemplate({ id: 'daily', name: 'Team daily', icon: 'hash', context: 'Edited.', sections: [] })
  setLocale('pt-BR')
  try {
    const names = new Map(store.listTemplates().map((template) => [template.id, template.name]))
    assert.equal(names.get('general'), 'Geral')
    assert.equal(names.get('daily'), 'Team daily')
  } finally {
    setLocale('en')
  }
  store.close()
})
