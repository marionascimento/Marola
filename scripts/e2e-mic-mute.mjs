// End-to-end test of muting in the call (the microphone button of Teams or Meet), with the same fakes as
// scripts/e2e-live.mjs. Each line written to $MAROLA_FAKE_MEET_FILE is what marola-meet-speakers would
// say (scripts/fake-meet-speakers.sh). Recording starts muted and is unmuted in the pause between the
// second and the third sentence of the microphone (12.3 to 13.5 s of the clip):
// - the second sentence ("integração com o Azure Boards", 6 to 12.3 s) stays out of the microphone channel;
// - the third ("tela de relatórios", 13.5 to 19.8 s) goes in;
// - the system audio goes in the whole time;
// - the screen shows "muted in the call" in place of the microphone bars, until it is unmuted.
// Usage: npm run e2e:mute  (builds first; needs npm run sample:ptbr)
import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { connect as connectDevTools, sleep } from './lib/devtools.mjs'
import { cutClips, launchApp, passes, reporter, stopApp } from './lib/e2e.mjs'

const PORT = 9343
// With MAROLA_E2E_SHOTS=<folder>, keeps a screenshot of the recording while muted.
const SHOTS = process.env.MAROLA_E2E_SHOTS ? path.resolve(process.env.MAROLA_E2E_SHOTS) : null
const MUTED = '{"event":"mic","muted":true,"label":"Unmute mic"}'
const OPEN = '{"event":"mic","muted":false,"label":"Mute mic"}'
// Seconds after the click when the person unmutes. The microphone clip starts up to ~1 s after the click
// (the microphone opening) and the blocks arrive up to ~0.6 s late: this falls in the middle of the pause
// between the sentences (12.3 to 13.5 s of the clip), before the third one arrives.
const UNMUTE_AT_SEC = 13.8

async function main() {
  const tmp = mkdtempSync(path.join(os.tmpdir(), 'marola-mute-'))
  const meetFile = path.join(tmp, 'meet')
  const clips = cutClips(tmp, { mic: [0, 22], system: [22, 22] })
  // The call is already muted when recording starts.
  writeFileSync(meetFile, `${MUTED}\n`)
  const app = launchApp({
    tmp,
    clips,
    port: PORT,
    env: {
      // The call alert is left for after the test.
      MAROLA_FAKE_CALL_DELAY: '9999',
      MAROLA_FAKE_MEET_FILE: meetFile,
      // The call tab stays in front for the whole recording.
      MAROLA_FAKE_MEET_SECONDS: '600'
    }
  })
  const { check, fail, finish } = reporter()

  try {
    const page = await connectDevTools({ port: PORT, shotsDir: SHOTS })
    await page.waitFor("!!document.querySelector('#new-meeting')", 30_000)
    await page.evaluate("document.querySelector('#new-meeting').click()")
    await page.waitFor("!!document.querySelector('#meeting-toggle')", 20_000)
    await page.evaluate("(() => { const c = document.querySelector('#system-audio'); if (!c.checked) c.click() })()")
    // The microphone clip starts playing when the recording opens the microphone, right after the click.
    const clicked = Date.now()
    await page.evaluate("document.querySelector('#meeting-toggle').click()")
    await page.waitFor("document.querySelector('#meeting-status')?.textContent.startsWith('Recording')", 30_000)
    const shown = await passes(page.waitFor("document.querySelector('#mic-muted')?.textContent.includes('muted in the call')", 5_000))
    check(shown, 'the screen shows "muted in the call" in place of the microphone bars')
    await page.shot('mute-1-recording')

    await sleep(Math.max(0, clicked + UNMUTE_AT_SEC * 1000 - Date.now()))
    appendFileSync(meetFile, `${OPEN}\n`)
    check(await passes(page.waitFor("!document.querySelector('#mic-muted')", 3_000)), 'the microphone bars come back after unmuting')

    // The microphone clip ends at 22 s; a little longer for the last sentence to be transcribed.
    await sleep(Math.max(0, clicked + 26_000 - Date.now()))
    const [{ id }] = await page.evaluate('window.marola.listMeetings()')
    await page.evaluate("document.querySelector('#meeting-toggle').click()")
    await page.waitFor("!!document.querySelector('#meeting-view')", 30_000)
    const saved = await page.evaluate(`window.marola.getMeeting(${id})`)
    const text = (channel) =>
      saved.segments
        .filter((s) => s.channel === channel)
        .map((s) => s.text)
        .join(' ')
        .toLowerCase()
    for (const s of saved.segments) console.log(`  [${s.channel}] ${s.startSec.toFixed(1)} s: ${s.text}`)
    check(!/integra|azure|revis/.test(text('mic')), 'the sentence said while muted ("integração com o Azure Boards ... para revisão") stayed out')
    check(text('mic').includes('relatório'), 'the sentence after unmuting ("tela de relatórios") went in')
    check(['almoço', 'setembro', 'orçamento'].some((word) => text('system').includes(word)), 'the system audio went in while muted too')
    const log = readFileSync(path.join(tmp, 'data', 'marola.log'), 'utf8')
    check(
      log.includes('] muted in the call: the microphone stays out') && log.includes('unmuted in the call: the microphone is back'),
      'the log records muting and unmuting'
    )
    page.close()
  } catch (error) {
    fail(error)
  } finally {
    await stopApp(app)
    rmSync(tmp, { recursive: true, force: true })
  }
  finish('muting in the call')
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
