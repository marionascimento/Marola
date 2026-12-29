#!/usr/bin/env node
// Stands in for the claude CLI in the end-to-end tests (scripts/e2e-*.mjs), without using any quota, with
// the calls of src/main/ai/claude-code.ts: answers "auth status", the questions (-p with stream-json) and
// the notes (-p with json), always the same ones and in the format of the real CLI. For the notes, it fails
// if the transcript does not bring speech from both channels (with MAROLA_FAKE_ONE_CHANNEL, any speech).
// On Windows the app gets here through fake-claude.cmd, in the format npm uses.
import { readFileSync } from 'node:fs'

const args = process.argv.slice(2)
const say = (value) => process.stdout.write(`${JSON.stringify(value)}\n`)

function answerQuestion(lines, prompt) {
  // In two pieces, like the real CLI, saying which material it got and repeating the question, for the test
  // to check.
  const material = /^<folder /.test(prompt) ? 'the meetings in the folder' : /^<meetings>/.test(prompt) ? 'all meetings' : 'a meeting'
  const question = lines.findLast((line) => line.startsWith('Question: '))?.slice(10) ?? ''
  const rest = `about ${material}. Question: ${question}`
  const delta = (text) => say({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text } } })
  say({ type: 'system', subtype: 'init' })
  delta('Fake answer ')
  setTimeout(() => {
    delta(rest)
    say({ type: 'result', subtype: 'success', is_error: false, result: `Fake answer ${rest}` })
  }, 1_000)
}

function writeNotes(lines) {
  // The system channel shows up as "Participants", "Participant 1"... or, once the voices have names (when
  // the notes are generated again), with the name of whoever spoke: anyone other than "You".
  const speech = lines.filter((line) => line.startsWith('['))
  const mine = speech.filter((line) => line.includes('] You: ')).length
  if (process.env.MAROLA_FAKE_ONE_CHANNEL ? speech.length === 0 : mine === 0 || speech.length === mine) {
    say({ type: 'result', subtype: 'error_during_execution', is_error: true, result: 'transcript without both channels' })
    process.exitCode = 1
    return
  }
  // The notes return what came in the prompt (participants, note template and the person's first note), for
  // the test to check that everything reached the AI. "people" says it recognized Flo in Participant 2 and
  // Eddy without knowing which voice. The action items fall one in each task list (mine, waiting on and to
  // sort), and the suggested folder is the first of the ones sent.
  const field = (name) => lines.find((line) => line.startsWith(`${name}: `))?.slice(name.length + 2)
  const after = (start) => {
    const at = lines.findIndex((line) => line.startsWith(start))
    return at === -1 ? '' : (lines[at + 1] ?? '')
  }
  const template = /^Note template: ([^.]*)\./m.exec(args.join('\n'))?.[1]
  const note = after('Notes the owner took during the meeting:')
  const folder = after("Owner's folders").replace(/^- /, '').replace(/:.*/, '')
  const points = [{ text: 'Point taken from the conversation', mine: false }]
  if (note) points.unshift({ text: note, mine: true })
  const structured_output = {
    title: field('Meeting title') || 'Test daily',
    summary: `Fake notes generated from ${speech.length} lines. Participants given: ${field('Participants') || 'none'}.`,
    sections: [{ heading: `Template ${template || 'none'}`, points }],
    decisions: ['Review the pull request today'],
    actionItems: [
      { task: 'Review the pull request', owner: 'You', due: 'today', dueDate: null },
      { task: 'Prepare the cost summary', owner: 'Flo', due: 'Wednesday', dueDate: null },
      { task: 'Update the API documentation', owner: null, due: null, dueDate: null }
    ],
    people: [
      { name: 'Flo', label: 'Participant 2' },
      { name: 'Eddy', label: null }
    ],
    folder: folder || null
  }
  say({ type: 'result', subtype: 'success', is_error: false, result: '', structured_output })
}

if (args[0] === 'auth') {
  say({ loggedIn: true, email: 'ana@acme.example', orgName: 'Acme', subscriptionType: 'team' })
} else {
  const prompt = readFileSync(0, 'utf8')
  if (args.includes('stream-json')) answerQuestion(prompt.split('\n'), prompt)
  else writeNotes(prompt.split('\n'))
}
