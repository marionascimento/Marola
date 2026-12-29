import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import type { AiProvider, AiRequest } from '../src/main/ai/provider'
import { generateNotes } from '../src/main/notes/generator'
import { setLocale } from '../src/shared/i18n'
import type { StoredSegment } from '../src/shared/types'

afterEach(() => setLocale('en'))

const NOTES = { title: 'Daily', summary: 'All on track.', sections: [], decisions: [], actionItems: [], people: [], folder: null }
const SEGMENTS: StoredSegment[] = [
  { channel: 'mic', startSec: 1, endSec: 2, text: 'Good morning.' },
  { channel: 'system', speaker: '1', startSec: 3, endSec: 4, text: 'Hi.' }
]

// An AI that always gives the same answer and stores what it was asked.
function fakeAi(answer: unknown): { ai: AiProvider; requests: AiRequest[] } {
  const requests: AiRequest[] = []
  const ai: AiProvider = {
    json: async (request) => {
      requests.push(request)
      return answer
    },
    ask: () => assert.fail('the notes are asked for as JSON')
  }
  return { ai, requests }
}

test('the notes follow the language of the meeting or the one chosen, not the one of the interface', async () => {
  const { ai, requests } = fakeAi(NOTES)
  setLocale('pt-BR')
  await generateNotes(ai, SEGMENTS)
  await generateNotes(ai, SEGMENTS, { language: 'en' })
  await generateNotes(ai, SEGMENTS, { language: 'pt-BR' })
  const rules = [/Write the notes in the language spoken in the meeting/, /Write the notes in English,/, /Write the notes in Brazilian Portuguese,/]
  requests.forEach(({ system }, index) => {
    assert.deepEqual(rules.map((rule) => rule.test(system)), rules.map((_, other) => other === index))
  })
  // The transcript keeps the labels the prompt explains.
  assert.match(requests[0].prompt, /Transcript:\n\[00:01\] You: Good morning\.\n\[00:03\] Participant 1: Hi\.$/)
})

test('the request brings what is known about the meeting and the template', async () => {
  const { ai, requests } = fakeAi(NOTES)
  await generateNotes(ai, SEGMENTS, {
    title: 'Acme sync',
    date: new Date(2026, 9, 26, 15).getTime(),
    participants: 'Ana Souza, Ben',
    myNotes: 'deploy on Friday',
    speakerNames: { '1': 'Ana Souza' },
    folders: [{ name: 'Acme', description: 'Client work' }, { name: 'Personal', description: '' }],
    template: { name: 'Committee', context: 'Decisions first.', sections: [] }
  })
  const [{ system, prompt }] = requests
  assert.match(system, /Note template: Committee\. Decisions first\.$/)
  assert.match(prompt, /^Meeting title: Acme sync\n\nMeeting date: Monday, October 26, 2026\n\nParticipants: Ana Souza, Ben\n/)
  assert.match(prompt, /- Acme: Client work\n- Personal: no description\n/)
  assert.match(prompt, /Notes the owner took during the meeting:\ndeploy on Friday\n/)
  assert.match(prompt, /\[00:03\] Ana Souza: Hi\.$/)
})

test('the suggested folder is only one of those sent, with its own spelling', async () => {
  const folders = [{ name: 'Acme', description: '' }]
  const suggest = async (folder: unknown, list = folders): Promise<string | null> =>
    (await generateNotes(fakeAi({ ...NOTES, folder }).ai, SEGMENTS, { folders: list })).folder
  assert.equal(await suggest('Acme'), 'Acme')
  assert.equal(await suggest(' acme '), 'Acme')
  assert.equal(await suggest('Globex'), null)
  assert.equal(await suggest(null), null)
  assert.equal(await suggest(3), null)
  assert.equal(await suggest('Acme', []), null)
})

test('the people recognized: trimmed, without the nameless ones, and an empty label is none', async () => {
  const parse = async (people: unknown) => (await generateNotes(fakeAi({ ...NOTES, people }).ai, SEGMENTS)).people
  assert.deepEqual(
    await parse([{ name: ' Ana ', label: ' Participant 1 ' }, { name: 'Ben', label: '' }, { name: 'Carla' }, { name: ' ', label: 'Participant 2' }, null, 'Diego']),
    [
      { name: 'Ana', label: 'Participant 1' },
      { name: 'Ben', label: null },
      { name: 'Carla', label: null }
    ]
  )
  assert.deepEqual(await parse(undefined), [])
})

test('nothing to summarize does not reach the AI; the person\'s notes alone are enough', async () => {
  const { ai, requests } = fakeAi(NOTES)
  await assert.rejects(generateNotes(ai, [], { myNotes: '  ' }), /no transcript or notes/)
  assert.equal(requests.length, 0)
  assert.equal((await generateNotes(ai, [], { myNotes: 'deploy on Friday' })).notes.title, 'Daily')
  // An answer that is not notes is an error, not empty notes.
  for (const answer of [null, {}, { ...NOTES, summary: undefined }]) {
    await assert.rejects(generateNotes(fakeAi(answer).ai, SEGMENTS), /without a title or summary/)
  }
})
