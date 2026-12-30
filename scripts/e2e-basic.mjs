// Shortest end-to-end test, and the one that also runs on Windows (in CI): records a meeting with the engine
// that runs on the CPU, stops it and checks the transcript, the notes and a question.
// - microphone: Chromium plays the English sample that comes with the Parakeet V3 model;
// - system audio: on Windows, the app's own hidden capture window, which here gets the same voice from Chromium's
//   fake device; the sound of a real call is only checked on a real computer. On the Mac, silence;
// - notes and questions: scripts/fake-claude.mjs;
// - the path of the models has an accent, as in the profile of a person called João.
// Usage: npm run e2e:basic  (builds first; needs npm run models:download -- --sherpa)
// or, for the packaged app: node scripts/e2e-basic.mjs <Marola.app, or the win-unpacked folder>
import { existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { ROOT } from './lib/data-dir.mjs'
import { connect, sleep } from './lib/devtools.mjs'
import { launchApp, passes, reporter, stopApp } from './lib/e2e.mjs'

const PORT = 9344
const WINDOWS = process.platform === 'win32'
const SHOTS = process.env.MAROLA_E2E_SHOTS ? path.resolve(process.env.MAROLA_E2E_SHOTS) : null
const MODELS = process.env.MAROLA_MODELS_DIR ? path.resolve(process.env.MAROLA_MODELS_DIR) : path.join(ROOT, 'models')
const VOICE = path.join(MODELS, 'sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8', 'test_wavs', 'en.wav')

async function main() {
  if (!existsSync(VOICE)) throw new Error('Run this first: npm run models:download -- --sherpa')
  const tmp = mkdtempSync(path.join(os.tmpdir(), 'marola-basic-'))
  const models = path.join(tmp, 'João')
  // A junction needs no special permission on Windows.
  symlinkSync(MODELS, models, 'junction')
  const app = launchApp({
    tmp,
    clips: { mic: VOICE, system: VOICE },
    port: PORT,
    packagedApp: process.argv[2] ? path.resolve(process.argv[2]) : null,
    env: {
      MAROLA_MODELS_DIR: models,
      MAROLA_FAKE_CALL_DELAY: '9999',
      // Only one channel ends up with speech.
      MAROLA_FAKE_ONE_CHANNEL: '1'
    }
  })
  const { check, fail, finish } = reporter()
  const log = () => readFileSync(path.join(tmp, 'data', 'marola.log'), 'utf8')
  try {
    const page = await connect({ port: PORT, shotsDir: SHOTS })
    await page.waitFor("!!document.querySelector('#new-meeting')", 60_000)
    await page.evaluate("window.marola.setEngine('sherpa')")
    await page.shot('basic-1-home')
    await page.evaluate("document.querySelector('#new-meeting').click()")
    await page.waitFor("!!document.querySelector('#meeting-toggle')", 20_000)
    // On the Mac, the fake capturer would play the same voice in both channels.
    if (!WINDOWS) await page.evaluate("(() => { const c = document.querySelector('#system-audio'); if (c.checked) c.click() })()")
    await page.evaluate("document.querySelector('#meeting-toggle').click()")
    await page.waitFor("document.querySelector('#meeting-status')?.textContent.startsWith('Recording')", 90_000)
    check(true, 'the recording started')
    const [{ id }] = await page.evaluate('window.marola.listMeetings()')
    const spoke = await passes(page.waitFor(`window.marola.getMeeting(${id}).then((m) => m.segments.length > 0)`, 90_000))
    check(spoke, 'what was said shows up during the recording')
    await page.shot('basic-2-recording')
    if (WINDOWS) {
      check(await passes(waitUntil(() => log().includes('system audio open'), 20_000)), 'the capture window of the system audio opened')
      check(await passes(waitUntil(() => log().includes('system audio, 10 s'), 20_000)), 'the system audio arrives')
    }
    await page.evaluate("document.querySelector('#meeting-toggle').click()")
    await page.waitFor("!!document.querySelector('#meeting-view')", 60_000)
    const saved = await page.evaluate(`window.marola.getMeeting(${id})`)
    for (const s of saved.segments) console.log(`  [${s.channel}] ${s.startSec.toFixed(1)} s: ${s.text}`)
    // On Windows both channels hear the same voice, and the app keeps the one of the call: the microphone is its echo.
    const channel = WINDOWS ? 'system' : 'mic'
    check(saved.segments.some((s) => s.channel === channel && /country/i.test(s.text)), `the ${channel} channel has what was said`)
    check(await passes(page.waitFor(`window.marola.getMeeting(${id}).then((m) => !!m.notes)`, 30_000)), 'the notes were written')
    const { notes, notesError } = await page.evaluate(`window.marola.getMeeting(${id})`)
    if (!notes) console.log(`  notes error: ${notesError}`)
    await page.shot('basic-3-notes')
    const answer = await page.evaluate(`window.marola.askChat(${id}, 'What did "we" agree?').then((m) => m.content ?? m.text, String)`)
    check(String(answer).includes('What did "we" agree?'), 'a question gets its answer, with the quotes intact')
    await page.evaluate("document.querySelector('#nav-settings')?.click()")
    await sleep(500)
    await page.shot('basic-4-settings')
    page.close()
  } catch (error) {
    fail(error)
  } finally {
    await stopApp(app)
    if (process.exitCode || process.env.CI) console.log(existsSync(path.join(tmp, 'data', 'marola.log')) ? log() : 'no log')
    // Windows may keep a file in use for a moment after the process ends.
    rmSync(models, { force: true, recursive: false })
    rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
  }
  finish('recording, notes and questions')
}

async function waitUntil(condition, timeoutMs) {
  const deadline = Date.now() + timeoutMs
  while (!condition()) {
    if (Date.now() > deadline) throw new Error('timed out')
    await sleep(250)
  }
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
