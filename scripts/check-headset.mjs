// Check of a headset that turns off in the middle of the meeting, with real audio, in .dev/Marola.app (like
// check:real). When a Bluetooth headset vanishes, the capturer of the system audio has to rebuild the
// capture instead of ending, and the microphone must not stay tied to the device that is gone.
// Starts the meeting, plays a phrase, connects a test "headset" (scripts/fake-headset.swift, which becomes
// the default output and input), turns it off and plays another phrase. Checks that the second phrase goes
// into the system channel at the right time of the meeting (the gap becomes silence), that the system
// capturer came back and that the microphone was opened again. Needs the microphone and system audio
// permissions already given to .dev/Marola.app. Uses a temporary database, deleted at the end.
// Usage: npm run check:headset
import { execFile, spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import readline from 'node:readline'
import { DatabaseSync } from 'node:sqlite'
import { assertNotRecording, openDevApp, quitDevApp } from './lib/dev-app.mjs'
import { connect as connectDevTools, sleep } from './lib/devtools.mjs'

const ROOT = path.resolve(import.meta.dirname, '..')
const PORT = 9375
const BEFORE = "Good morning, everyone. Let's start the planning meeting."
const AFTER = 'The headset ran out of battery, but the recording goes on through the computer.'
const HEADSET_SEC = 5
const speak = (text) => new Promise((resolve) => execFile('say', ['-v', 'Samantha', text], resolve))

// Turns on the test headset: `connected` resolves when it becomes the default, `gone` when it vanishes.
function connectHeadset() {
  const child = spawn('swift', [path.join(ROOT, 'scripts', 'fake-headset.swift'), String(HEADSET_SEC)], { stdio: ['ignore', 'pipe', 'inherit'] })
  const lines = readline.createInterface({ input: child.stdout })
  const gone = new Promise((resolve, reject) => {
    lines.on('line', (line) => line === 'disconnected' && resolve(Date.now()))
    child.on('exit', (code) => code !== 0 && reject(new Error(`the test headset failed (code ${code})`)))
  })
  const connected = new Promise((resolve) => lines.on('line', (line) => line === 'connected' && resolve(Date.now())))
  return { connected, gone }
}

async function main() {
  assertNotRecording()
  await quitDevApp(PORT)
  const data = mkdtempSync(path.join(os.tmpdir(), 'marola-headset-'))
  const log = path.join(data, 'app.log')
  // MAROLA_AUDIO_TAP replaces the system capturer, to compare with another version of it.
  const { MAROLA_AUDIO_TAP } = process.env
  openDevApp({ data, port: PORT, log, env: MAROLA_AUDIO_TAP ? { MAROLA_AUDIO_TAP } : {} })
  const problems = []
  let afterAt = 0
  let warning = ''
  try {
    const page = await connectDevTools({ port: PORT, pollMs: 100 })
    await page.waitFor("!!document.querySelector('#new-meeting')", 20_000)
    await page.evaluate("document.querySelector('#new-meeting').click()")
    await page.waitFor("!!document.querySelector('#meeting-toggle')", 5_000)
    await sleep(3000)
    await page.evaluate("document.querySelector('#meeting-toggle').click()")
    await page.waitFor("document.querySelector('#meeting-status')?.textContent.startsWith('Recording')", 25_000)
    await sleep(1000)
    await speak(BEFORE)
    await sleep(1000)

    const headset = connectHeadset()
    await headset.connected
    console.log(`test headset connected; it vanishes in ${HEADSET_SEC} s`)
    await headset.gone
    console.log('test headset disconnected')
    await sleep(2500)
    afterAt = Date.now()
    await speak(AFTER)
    await sleep(3000)
    warning = await page.evaluate("[...document.querySelectorAll('[role=alert]')].map((el) => el.textContent).join(' | ')")
    await page.evaluate("document.querySelector('#meeting-toggle').click()")
    await page.waitFor("!document.querySelector('#meeting-status') || document.querySelector('#meeting-status').textContent.startsWith('Stopped')", 20_000)
    page.close()
  } finally {
    await quitDevApp(PORT)
  }

  const db = new DatabaseSync(path.join(data, 'marola.db'))
  const meeting = db.prepare('select started_at as startedAt from meetings order by id desc limit 1').get()
  const saved = db.prepare('select channel, start_sec as startSec, text from segments order by start_sec').all()
  db.close()
  const appLog = readFileSync(log, 'utf8').split('\n')
  rmSync(data, { recursive: true, force: true })

  for (const line of appLog.filter((l) => /marola-audio-tap|reopened|no system audio/.test(l))) console.log(line)
  for (const s of saved) console.log(`  [${s.channel} ${s.startSec.toFixed(1)} s] ${s.text}`)
  if (warning) console.log(`warning on screen: ${warning}`)

  const system = saved.filter((s) => s.channel === 'system')
  const after = system.find((s) => /battery|recording|computer/i.test(s.text))
  if (!system.some((s) => /everyone|planning/i.test(s.text))) problems.push('the phrase from before the headset did not go into the system channel')
  if (!after) problems.push('the phrase from after the headset did not go into the system channel')
  else {
    // The phrase played `expected` seconds after the start of the meeting; without silence in the gap, it
    // would fall earlier, when the headset was connected.
    const expected = (afterAt - meeting.startedAt) / 1000
    console.log(`later phrase: played at ${expected.toFixed(1)} s and saved at ${after.startSec.toFixed(1)} s`)
    if (Math.abs(after.startSec - expected) > 2) problems.push(`the later phrase was saved at ${after.startSec.toFixed(1)} s, expected ~${expected.toFixed(1)} s`)
  }
  const changedAt = appLog.findIndex((line) => line.includes('"event":"output-changed"'))
  if (changedAt < 0 || !appLog.slice(changedAt).some((line) => line.includes('"event":"started"'))) {
    problems.push('the system capturer did not come back after the output changed')
  }
  if (!appLog.some((l) => l.includes('microphone reopened'))) problems.push('the microphone was not opened again')

  if (problems.length > 0) {
    console.error(`FAILED: ${problems.join('; ')}`)
    process.exitCode = 1
  } else {
    console.log('OK: the headset connected and turned off during the meeting, and the audio of both channels went on, at the right time')
  }
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
