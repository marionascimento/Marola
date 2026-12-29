import assert from 'node:assert/strict'
import { test } from 'node:test'
import { normalizeNotes, sectionsToText, textToSections } from '../src/shared/notes'

test('old notes, with only topics, get no sections', () => {
  const notes = normalizeNotes({
    title: ' Daily ',
    summary: 'Summary.',
    decisions: ['Postpone the deploy', ''],
    actionItems: [{ task: 'Create the index', owner: '', due: 'tomorrow' }, { owner: 'Flo' }],
    topics: ['deploy']
  })
  assert.deepEqual(notes, {
    title: 'Daily',
    summary: 'Summary.',
    sections: [],
    decisions: ['Postpone the deploy'],
    actionItems: [{ task: 'Create the index', owner: null, due: 'tomorrow' }]
  })
})

test('rejects notes without a title or summary', () => {
  assert.throws(() => normalizeNotes({ title: 'x' }))
  assert.throws(() => normalizeNotes(null))
})

test('sections become text and come back, keeping what was the person\'s', () => {
  const sections = [
    { heading: 'Deploy', points: [{ text: 'Moved to Friday', mine: true }, { text: 'Slow database', mine: false }] },
    { heading: 'Costs', points: [{ text: '15% over', mine: false }] }
  ]
  const text = sectionsToText(sections)
  assert.equal(text, '## Deploy\n- Moved to Friday\n- Slow database\n\n## Costs\n- 15% over')
  assert.deepEqual(textToSections(text, sections), sections)
  // A rewritten point is no longer the person's; text before the first heading gets no heading.
  assert.deepEqual(textToSections('loose\n## Deploy\n- Moved to Monday\n* Slow database', sections), [
    { heading: '', points: [{ text: 'loose', mine: false }] },
    { heading: 'Deploy', points: [{ text: 'Moved to Monday', mine: false }, { text: 'Slow database', mine: false }] }
  ])
})
