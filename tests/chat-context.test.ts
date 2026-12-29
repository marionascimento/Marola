import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chatKey, chatPrompt, folderContext, meetingContext, meetingsContext } from '../src/shared/chat-context'
import { getLocale, setLocale } from '../src/shared/i18n'
import type { ChatMessage, MeetingDetail } from '../src/shared/types'

const meeting: MeetingDetail = {
  id: 7,
  title: 'Daily',
  participants: 'Eddy',
  speakerNames: { '1': 'Flo' },
  startedAt: new Date(2026, 9, 24, 9, 30).getTime(),
  endedAt: new Date(2026, 9, 24, 9, 45).getTime(),
  template: 'daily',
  folderId: null,
  suggestedFolderId: null,
  myNotes: 'deploy postponed',
  notes: null,
  notesError: null,
  segments: [
    { channel: 'system', speaker: '1', startSec: 65, endSec: 70, text: 'The database is slow.' },
    { channel: 'mic', startSec: 3, endSec: 5, text: 'Good morning.' }
  ]
}

test('one meeting has the notes, the template and the transcript in order, with the names given', () => {
  const context = meetingContext(meeting)
  assert.match(context, /^<meeting>\n\n# Daily\n/)
  assert.match(context, /Note template: Daily/)
  assert.match(context, /Owner's notes:\ndeploy postponed/)
  assert.match(context, /Transcript:\n\[00:03\] You: Good morning\.\n\[01:05\] Flo: The database is slow\.\n\n<\/meeting>$/)
})

test('several meetings go without the transcript', () => {
  const context = meetingsContext([meeting])
  assert.doesNotMatch(context, /Transcript/)
  assert.match(context, /^<meetings>\n\n<meeting>/)
  assert.equal(meetingsContext([]), '<meetings>\n\n(no saved meetings)\n\n</meetings>')
})

test('a folder goes before its meetings, with what it is for', () => {
  assert.match(folderContext({ name: 'The "big" one', description: 'Acme work' }, [meeting]), /^<folder name="The 'big' one">\nAcme work\n<\/folder>\n\n<meetings>/)
  assert.match(folderContext({ name: 'Acme', description: '' }, []), /^<folder name="Acme"><\/folder>\n\n<meetings>/)
})

test('each conversation has its own key', () => {
  assert.deepEqual([chatKey(null), chatKey(7), chatKey({ folderId: 3 })], ['all', 'meeting:7', 'folder:3'])
})

test('the question goes after the material and the last messages', () => {
  const history: ChatMessage[] = Array.from({ length: 14 }, (_, i) => ({
    id: i,
    role: i % 2 === 0 ? 'user' : 'assistant',
    text: `m${i}`,
    createdAt: 0
  }))
  const prompt = chatPrompt('<meeting>x</meeting>', history, '  and now? ')
  assert.match(prompt, /^<meeting>x<\/meeting>\n\n<conversation>\nQuestion: m2\n\nAnswer: m3/)
  assert.doesNotMatch(prompt, /m1\n/)
  assert.match(prompt, /Answer: m13\n<\/conversation>\n\nQuestion: and now\?$/)
  assert.equal(chatPrompt('M', [], 'hi'), 'M\n\nQuestion: hi')
})

test('what goes to the AI is in English even with the app in another language', () => {
  setLocale('pt-BR')
  try {
    assert.match(meetingContext(meeting), /Participants: Eddy/)
    assert.equal(getLocale(), 'pt-BR')
  } finally {
    setLocale('en')
  }
})
