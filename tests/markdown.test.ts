import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { setLocale } from '../src/shared/i18n'
import { meetingMarkdown } from '../src/shared/markdown'
import type { MeetingDetail } from '../src/shared/types'

afterEach(() => setLocale('en'))

const base: MeetingDetail = {
  id: 1,
  title: null,
  participants: 'Eddy, Flo',
  speakerNames: {},
  startedAt: new Date(2026, 9, 24, 9, 30).getTime(),
  endedAt: new Date(2026, 9, 24, 9, 45).getTime(),
  template: 'general',
  folderId: null,
  suggestedFolderId: null,
  myNotes: '',
  notes: null,
  notesError: null,
  segments: []
}
const withNotes: MeetingDetail = {
  ...base,
  notes: {
    title: 'Team daily',
    summary: 'All on track.',
    sections: [
      {
        heading: 'Deploy',
        points: [
          { text: 'The new version moved to Friday', mine: true },
          { text: 'The database is slow on the customers screen', mine: false }
        ]
      }
    ],
    decisions: [],
    actionItems: [
      { task: 'Review the pull request', owner: 'Flo', due: 'today' },
      { task: 'Write the release notes', owner: 'You', due: null },
      { task: 'Update the board', owner: null, due: null }
    ]
  }
}

test('writes the sections and skips the empty ones', () => {
  const markdown = meetingMarkdown(withNotes)
  assert.match(markdown, /^# Team daily\n\n10\/24\/2026, 09:30\sAM\nParticipants: Eddy, Flo\n\nAll on track\.\n/)
  assert.match(markdown, /## Deploy\n\n- The new version moved to Friday\n- The database is slow on the customers screen\n/)
  assert.doesNotMatch(markdown, /Decisions/)
  assert.match(
    markdown,
    /## Next steps\n\n- \[ \] Review the pull request \(Flo, today\)\n- \[ \] Write the release notes \(You\)\n- \[ \] Update the board\n$/
  )
  assert.doesNotMatch(markdown, /—/)
})

test('in Portuguese, the fixed texts, the date and "You" change; the notes stay as written', () => {
  setLocale('pt-BR')
  const markdown = meetingMarkdown(withNotes)
  assert.match(markdown, /^# Team daily\n\n24\/10\/2026, 09:30\nParticipantes: Eddy, Flo\n\nAll on track\.\n/)
  assert.match(markdown, /## Próximos passos\n\n- \[ \] Review the pull request \(Flo, today\)\n- \[ \] Write the release notes \(Você\)\n/)
  assert.equal(meetingMarkdown({ ...base, participants: null }), '# Reunião sem título\n\n24/10/2026, 09:30\n\n_Sem notas._\n')
})

test('meeting without notes', () => {
  const markdown = meetingMarkdown({ ...base, participants: null })
  assert.match(markdown, /^# Untitled meeting\n\n10\/24\/2026, 09:30\sAM\n\n_No notes\._\n$/)
})
