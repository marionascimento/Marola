// Shortest end-to-end test, and the one that also runs on Windows (in CI): records a meeting with the engine
// that runs on the CPU, stops it and checks the transcript, the notes and a question.
// - microphone: Chromium plays the English sample of the Parakeet V3 model, downloaded the first time;
// - model: when it is not in models/ (or $MAROLA_MODELS_DIR), downloaded through the app, as a person would;
// - system audio: on Windows, the app's own hidden capture window, which here gets the same voice from Chromium's
//   fake device; the sound of a real call is only checked on a real computer. On the Mac, silence;
// - notes and questions: scripts/fake-claude.mjs;
// - the path of the models has an accent, as in the profile of a person called João.
// Usage: npm run e2e:basic  (builds first)
// or, for the packaged app: node scripts/e2e-basic.mjs <Marola.app, or the win-unpacked folder>
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { ROOT } from './lib/data-dir.mjs'
import { connect, sleep } from './lib/devtools.mjs'
import { launchApp, passes, reporter, stopApp } from './lib/e2e.mjs'

const PORT = 9344
const WINDOWS = process.platform === 'win32'
const SHOTS = process.env.MAROLA_E2E_SHOTS ? path.resolve(process.env.MAROLA_E2E_SHOTS) : null
const MODELS = process.env.MAROLA_MODELS_DIR ? path.resolve(process.env.MAROLA_MODELS_DIR) : path.join(ROOT, 'models')
const VOICE = path.join(ROOT, 'samples', 'voice-en.wav')
const VOICE_URL =
  'https://huggingface.co/csukuangfj/sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8/resolve/2bda32ec70b097a55adaa07d9a7173915b43cc78/test_wavs/en.wav'

async function main() {
  if (!existsSync(VOICE)) {
    const response = await fetch(VOICE_URL)
    if (!response.ok) throw new Error(`could not download the voice: HTTP ${response.status}`)
    mkdirSync(path.dirname(VOICE), { recursive: true })
    writeFileSync(VOICE, Buffer.from(await response.arrayBuffer()))
  }
  mkdirSync(MODELS, { recursive: true })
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
    await page.waitFor("!!document.querySelector('#new-meeting, #welcome')", 60_000)
    await page.evaluate("window.marola.setEngine('sherpa')")
    const modelStatus = () => page.evaluate('window.marola.getModelState().then((s) => s.status)')
    if ((await modelStatus()) !== 'ready') {
      const refused = await page.evaluate('window.marola.startMeeting({}).then(() => false, () => true)')
      check(refused, 'without the model, the recording does not start')
      check(await passes(page.waitFor("!!document.querySelector('#welcome #model-download')", 5_000)), 'a new installation opens on the preparation')
      await page.shot('basic-1-welcome')
      await page.evaluate("document.querySelector('#model-download').click()")
      check(await passes(page.waitFor("Number(document.querySelector('#model-notice [role=progressbar]')?.ariaValueNow) > 0", 60_000)), 'the download shows its progress')
      await page.shot('basic-1-download')
      await page.evaluate("document.querySelector('#welcome-close').click()")
      check(await passes(page.waitFor("!!document.querySelector('#new-meeting') && !!document.querySelector('#model-notice')", 5_000)), 'leaving it, the download goes on in the home view')
      await page.waitFor("window.marola.getModelState().then((s) => s.status === 'ready' || !!s.error)", 600_000)
      check((await modelStatus()) === 'ready', 'the model was downloaded through the app')
      check(await passes(page.waitFor("!document.querySelector('#model-notice')", 5_000)), 'the notice goes away')
    }
    check(await passes(page.waitFor("!!document.querySelector('#new-meeting')", 5_000)), 'with the model, the home view opens')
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
    // Changes the computer: only from scripts/test-installer.mjs, in CI.
    if (process.env.MAROLA_E2E_LOGIN_ITEM) {
      await page.evaluate('window.marola.setOpenAtLogin(true)')
      check(await page.evaluate('window.marola.getOpenAtLogin()'), 'open at login turns on')
    }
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
