// Check of dictation on a real Mac, through .dev/Marola.app (which has the Accessibility and microphone
// permissions): opens a new document in TextEdit, holds the dictation key, speaks a phrase through the
// speakers (say; without headphones, the microphone hears it) and releases. Checks that the phrase went into
// TextEdit, how long it took after the release and that the clipboard went back to what it was. Then it
// fixes "dictation" to "Dictation" in TextEdit and checks that the word went into the dictionary ("Add
// words automatically"). Uses the right Option as the key, so as not to trigger Handy (which listens for
// fn) or the 🌐 of macOS. The key is sent by marola-dictation itself (--post-key), opened through Marola so
// that its permission applies. Uses a temporary database. Does not run during a recording.
// Usage: npm run check:dictation
import { execFile, execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { APP, assertNotRecording, openDevApp, quitDevApp } from './lib/dev-app.mjs'
import { connect as connectDevTools, sleep } from './lib/devtools.mjs'

const ROOT = path.resolve(import.meta.dirname, '..')
const HELPER = path.join(ROOT, 'native', 'desktop', '.build', 'release', 'marola-dictation')
const PORT = 9373
const PHRASE = 'This is a test of the Marola dictation, with the real microphone.'
const CLIPBOARD = 'marola: clipboard before the dictation'

const run = (command, args) => execFileSync(command, args, { encoding: 'utf8' }).trim()
const appleScript = (...lines) => run('osascript', lines.flatMap((line) => ['-e', line]))

// Sends the key through marola-dictation, opened as a child of Marola (Electron as Node), so that macOS
// asks for Marola's Accessibility permission and not the terminal's. In the background (-g), so that
// TextEdit stays focused.
function postKey(poster, state) {
  execFileSync('open', ['-n', '-g', '-W', '--env', 'ELECTRON_RUN_AS_NODE=1', APP, '--args', poster, state])
}

async function main() {
  assertNotRecording()
  // Muted, say makes no sound and the model makes up sentences from the noise of the room.
  if (appleScript('output muted of (get volume settings)') === 'true') {
    throw new Error('the Mac is muted: the microphone would not hear the phrase; unmute it and run this again')
  }
  const previousClipboard = run('pbpaste', [])
  // The phrase goes from the speakers to the microphone: at a low volume it arrives weak and the text comes
  // out wrong. The volume goes up only during the test and is restored at the end.
  const previousVolume = Number(appleScript('output volume of (get volume settings)'))
  await quitDevApp(PORT)
  const data = mkdtempSync(path.join(os.tmpdir(), 'marola-dictation-'))
  const poster = path.join(data, 'key.cjs')
  writeFileSync(
    poster,
    `require('child_process').execFileSync(${JSON.stringify(HELPER)}, ['--post-key', 'rightOption', process.argv[2]])\n`
  )
  const log = path.join(data, 'app.log')
  openDevApp({ data, port: PORT, log })
  const problems = []
  let typed = ''
  let latency = null
  let clipboardBack = false
  let learned = null
  try {
    const page = await connectDevTools({ port: PORT, pollMs: 100 })
    await page.waitFor("!!document.querySelector('#new-meeting')", 20_000)
    // Without muting the Mac: the phrase comes out of the speakers and would be cut right at the start.
    await page.evaluate("window.marola.setDictation({ enabled: true, key: 'rightOption', muteAudio: false })")
    await page.waitFor('window.marola.getDictationStatus().then((status) => status.listening)', 10_000)
    // The transcription process of dictation starts along with it; the first dictation waits for it.
    await sleep(3000)

    execFileSync('pbcopy', { input: CLIPBOARD })
    appleScript('tell application "TextEdit" to activate', 'tell application "TextEdit" to make new document')
    await sleep(1000)

    if (previousVolume < 70) appleScript('set volume output volume 70')
    postKey(poster, 'down')
    await new Promise((resolve) => execFile('say', ['-v', 'Samantha', PHRASE], resolve))
    appleScript(`set volume output volume ${previousVolume}`)
    await sleep(400)
    postKey(poster, 'up')
    const released = Date.now()
    for (let waited = 0; waited < 15_000 && !typed; waited += 100) {
      await sleep(100)
      typed = appleScript('tell application "TextEdit" to get text of document 1')
    }
    if (typed) latency = Date.now() - released
    await sleep(1500)
    clipboardBack = run('pbpaste', []) === CLIPBOARD
    // The person fixes a word and leaves the field: the fix goes into the dictionary.
    if (typed.includes('dictation')) {
      appleScript(`tell application "TextEdit" to set text of document 1 to ${JSON.stringify(typed.replace('dictation', 'Dictation'))}`)
      await sleep(600)
      appleScript('tell application "Finder" to activate')
      learned = await page
        .waitFor("window.marola.getSettings().then((s) => s.dictation.dictionary.split('\\n').includes('Dictation'))", 5_000)
        .then(() => true, () => false)
    }
    page.close()
  } finally {
    try {
      appleScript('tell application "TextEdit" to close document 1 saving no')
    } catch {
      // the document did not open
    }
    execFileSync('pbcopy', { input: previousClipboard })
    appleScript(`set volume output volume ${previousVolume}`)
    await quitDevApp(PORT)
    rmSync(data, { recursive: true, force: true })
  }

  console.log(`  TextEdit: ${typed || '(empty)'}`)
  if (latency !== null) console.log(`  the text showed up ${latency} ms after releasing the key`)
  const missing = ['test', 'dictation', 'microphone'].filter((word) => !typed.toLowerCase().includes(word))
  if (missing.length > 0) problems.push(`the text in TextEdit did not bring: ${missing.join(', ')}`)
  if (latency !== null && latency > 2500) problems.push(`took ${latency} ms for the text to show up`)
  if (!clipboardBack) problems.push('the clipboard did not go back to what it was before the dictation')
  if (learned === false) problems.push('the fix in TextEdit did not go into the dictionary')
  if (problems.length > 0) {
    console.error(`FAILED: ${problems.join('; ')}`)
    process.exitCode = 1
  } else {
    console.log(`OK: the phrase went into TextEdit, the clipboard went back to what it was${learned ? ' and the fix went into the dictionary' : ''}`)
  }
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
