// Check with the real microphone and system audio, in .dev/Marola.app opened by macOS, as in npm run
// start:mac. The automatic test (e2e) uses fake devices and misses problems of the macOS audio, such as
// the audio context freezing for 20 s when it is created while the system capture starts. Needs the
// microphone and system audio permissions already given to it. Plays a phrase through the speakers (say)
// and checks: "Recording" within 3 s, partial text while the phrase plays, and the phrase saved in the
// system channel (it plays on the audio output; with headphones, the microphone does not even hear it).
// Also run it with a Bluetooth headset as input and output: in a call it drops to 16 kHz. Shows the format
// the system capturer got. Uses a temporary database, deleted at the end.
// Usage: npm run check:real
import { execFile } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { assertNotRecording, openDevApp, quitDevApp } from './lib/dev-app.mjs'
import { connect as connectDevTools, sleep } from './lib/devtools.mjs'

const PORT = 9372
const PHRASE = 'Good morning, everyone. This is a Marola test with the real microphone, to see the text show up while I talk.'

async function main() {
  assertNotRecording()
  await quitDevApp(PORT)
  const data = mkdtempSync(path.join(os.tmpdir(), 'marola-real-'))
  const log = path.join(data, 'app.log')
  openDevApp({ data, port: PORT, log })
  const problems = []
  try {
    const page = await connectDevTools({ port: PORT, pollMs: 100 })
    // The app opens on the home screen; "New meeting" leads to the recording.
    await page.waitFor("!!document.querySelector('#new-meeting')", 20_000)
    await page.evaluate("document.querySelector('#new-meeting').click()")
    await page.waitFor("!!document.querySelector('#meeting-toggle')", 5_000)
    // Like someone who opens the app and starts the meeting right after.
    await sleep(3000)
    const t0 = Date.now()
    await page.evaluate("document.querySelector('#meeting-toggle').click()")
    const started = await page
      .waitFor("document.querySelector('#meeting-status')?.textContent.startsWith('Recording')", 25_000)
      .then(() => Date.now() - t0, () => null)
    if (started === null) throw new Error(`did not get to "Recording" in 25 s: ${await page.evaluate("document.querySelector('main').innerText.slice(0, 200)")}`)
    console.log(`Recording in ${started} ms`)
    if (started > 3000) problems.push(`took ${started} ms to start recording`)

    const t1 = Date.now()
    const speaking = new Promise((resolve) => execFile('say', ['-v', 'Samantha', PHRASE], resolve))
    const firstText = await page
      .waitFor("document.querySelectorAll('#partials li').length > 0", 10_000)
      .then(() => Date.now() - t1, () => null)
    console.log(firstText === null ? 'no partial text' : `first text ${firstText} ms after the phrase started playing`)
    if (firstText === null || firstText > 4000) problems.push('the text did not show up while the phrase was playing')
    await speaking
    await sleep(2500)
    await page.evaluate("document.querySelector('#meeting-toggle').click()")
    await page.waitFor("!document.querySelector('#meeting-status') || document.querySelector('#meeting-status').textContent.startsWith('Stopped')", 20_000)
    page.close()
  } finally {
    await quitDevApp(PORT)
  }
  const db = new DatabaseSync(path.join(data, 'marola.db'))
  const saved = db.prepare('select channel, text from segments order by start_sec').all()
  db.close()
  const tap = readFileSync(log, 'utf8').split('\n').filter((line) => line.includes('[marola-audio-tap]'))
  rmSync(data, { recursive: true, force: true })
  for (const line of tap) console.log(line)
  for (const s of saved) console.log(`  [${s.channel}] ${s.text}`)
  const text = saved.filter((s) => s.channel === 'system').map((s) => s.text).join(' ').toLowerCase()
  const missing = ['everyone', 'test', 'microphone'].filter((word) => !text.includes(word))
  if (missing.length > 0) problems.push(`the system audio did not bring: ${missing.join(', ')}`)

  if (problems.length > 0) {
    console.error(`FAILED: ${problems.join('; ')}`)
    process.exitCode = 1
  } else {
    console.log('OK: it started fast, the text showed up while the phrase was playing and the system audio brought the phrase')
  }
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
