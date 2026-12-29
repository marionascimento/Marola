#!/usr/bin/env node
// Stands in for marola-dictation in the end-to-end tests (scripts/e2e-live.mjs): the key is pressed and
// released when the test writes "shortcut down" or "shortcut up" (one per line) to the file
// $MAROLA_FAKE_DICTATION_KEYS; the focused field is the message box of Slack; what would be pasted goes to
// $MAROLA_FAKE_DICTATION_PASTE. After the paste, the "person" fixes "daily" to "Daily" (for the dictionary
// to learn). Ends when stdin closes.
import { appendFileSync, existsSync, readFileSync } from 'node:fs'
import readline from 'node:readline'

const keysFile = process.env.MAROLA_FAKE_DICTATION_KEYS
const pasteFile = process.env.MAROLA_FAKE_DICTATION_PASTE
const emit = (event) => process.stdout.write(`${JSON.stringify(event)}\n`)

emit({ event: 'ready', fnUsage: null, handy: false })

let done = 0
setInterval(() => {
  if (!keysFile || !existsSync(keysFile)) return
  const lines = readFileSync(keysFile, 'utf8').split('\n').filter(Boolean)
  for (const line of lines.slice(done)) {
    const [kind, state] = line.split(' ')
    emit({ event: 'key', kind, down: state === 'down', at: Date.now() })
  }
  done = lines.length
}, 100)

readline.createInterface({ input: process.stdin }).on('line', (line) => {
  const command = JSON.parse(line)
  if (command.cmd === 'context') {
    emit({
      event: 'context',
      id: command.id,
      bundleId: 'com.tinyspeck.slackmacgap',
      appName: 'Slack',
      role: 'AXTextArea',
      url: null,
      before: '',
      secure: false,
      terms: command.screen ? ['Eddy Flores'] : []
    })
  } else if (command.cmd === 'paste') {
    if (pasteFile) appendFileSync(pasteFile, `${command.text}\n`)
    emit({ event: 'paste', id: command.id, ok: true })
    if (command.learn && command.text.includes('daily')) {
      setTimeout(() => emit({ event: 'edited', pasted: command.text, edited: command.text.replace('daily', 'Daily') }), 300)
    }
  } else if (command.cmd === 'status') {
    emit({ event: 'status', id: command.id, fnUsage: null, handy: false })
  }
}).on('close', () => process.exit(0))
