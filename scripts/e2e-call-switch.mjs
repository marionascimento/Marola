// End-to-end test of a call switch while recording (src/shared/call-switch.ts), with the same fakes as
// scripts/e2e-live.mjs. Each line written to $MAROLA_FAKE_CALL_SWITCH_FILE makes Chrome release the
// microphone and take it back (scripts/fake-call-watch.sh), and the line is the call screen afterwards
// (scripts/fake-meet-speakers.sh):
// 1. Another Meet room: the previous meeting stops (with its notes) and recording goes on in a new one,
//    with the title of the call; the floating alert says "Now recording" and "Do not record" deletes it.
// 2. Without the call screen (like Teams or Zoom in the desktop app): the alert asks. "Same call" stays
//    in the same meeting; "Split" switches.
// Before that, with the first call recording, it switches the language in Settings to Portuguese and back:
// the interface is redrawn and the recording goes on.
// Usage: npm run e2e:switch  (builds first; needs npm run sample:ptbr)
import { appendFileSync, mkdtempSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { connect as connectDevTools, setField, sleep } from './lib/devtools.mjs'
import { cutClips, launchApp, passes, reporter, stopApp } from './lib/e2e.mjs'

const PORT = 9342
// With MAROLA_E2E_SHOTS=<folder>, keeps screenshots of the alert.
const SHOTS = process.env.MAROLA_E2E_SHOTS ? path.resolve(process.env.MAROLA_E2E_SHOTS) : null
// Without `popup`, the app window; with it, the floating window of the call alert.
const connect = (popup = false) =>
  connectDevTools({ port: PORT, shotsDir: SHOTS, match: (t) => t.url.includes('#call-alert') === popup && !t.url.includes('#dictation') })
const OTHER_MEET =
  '{"event":"meet","title":"Meet - Call B","url":"https://meet.google.com/xyz-wxyz-xyz","participants":[{"name":"Zed","speaking":true}]}'
const RECORDING = "document.querySelector('#meeting-status')?.textContent.startsWith('Recording')"

const meetings = (page) =>
  page.evaluate('window.marola.listMeetings().then((list) => list.map((m) => ({ id: m.id, title: m.title, live: m.endedAt === null })))')
const recording = async (page) => (await meetings(page)).find((m) => m.live) ?? null

// Seconds on the timer of the recording screen ("Recording · 0:12").
const elapsed = (page) =>
  page.evaluate(
    "document.querySelector('#meeting-status').textContent.match(/[\\d:]+$/)[0].split(':').reduce((total, part) => total * 60 + Number(part), 0)"
  )

// Switches the language in Settings, goes back to the recording through the card in the sidebar and
// checks both screens in that language.
async function switchLanguage(page, { language, settings, status, open }) {
  await page.evaluate("document.querySelector('#nav-settings').click()")
  await page.waitFor("!!document.querySelector('#language') && !document.querySelector('#language').disabled", 5_000)
  await page.evaluate(setField('#language', language))
  const redrawn = await passes(
    page.waitFor(`document.documentElement.lang === '${language}' && document.querySelector('#settings h1')?.textContent === '${settings}'`, 5_000)
  )
  if (!redrawn) console.error('settings on screen:', await page.evaluate("document.documentElement.lang + ' | ' + document.body.innerText.slice(0, 600)"))
  await page.evaluate(`[...document.querySelectorAll('#sidebar button')].find((button) => button.textContent.trim() === '${open}').click()`)
  const live = await passes(page.waitFor(`document.querySelector('#meeting-status')?.textContent.startsWith('${status}')`, 5_000))
  return redrawn && live
}

async function main() {
  const tmp = mkdtempSync(path.join(os.tmpdir(), 'marola-switch-'))
  const switchFile = path.join(tmp, 'switch')
  const clips = cutClips(tmp, { mic: [0, 22], system: [22, 22] })
  const app = launchApp({
    tmp,
    clips,
    port: PORT,
    env: {
      MAROLA_FAKE_CALL_DELAY: '1',
      MAROLA_FAKE_CALL_SWITCH_FILE: switchFile,
      // Without the call screen, the alert asks after 3 s (20 s in real use).
      MAROLA_CALL_SWITCH_MS: '3000'
    }
  })
  const { check, fail, finish } = reporter()

  try {
    const page = await connect()
    await page.waitFor("!!document.querySelector('#new-meeting')", 30_000)
    // Chrome opens the microphone 1 s after the app opens; the call alert may show up and is ignored.
    await sleep(5_000)
    await page.evaluate("document.querySelector('#new-meeting').click()")
    await page.waitFor("!!document.querySelector('#meeting-toggle')", 20_000)
    await page.evaluate("(() => { const c = document.querySelector('#system-audio'); if (!c.checked) c.click() })()")
    await page.evaluate("document.querySelector('#meeting-toggle').click()")
    await page.waitFor(RECORDING, 30_000)
    const first = await recording(page)
    console.log('recording; waiting for speech in the first call...')
    await page.waitFor(`window.marola.getMeeting(${first.id}).then((m) => m.segments.length >= 1)`, 60_000)

    // The language changes while recording.
    const before = { sec: await elapsed(page), segments: (await page.evaluate(`window.marola.getMeeting(${first.id})`)).segments.length }
    check(
      await switchLanguage(page, {
        language: 'pt-BR',
        settings: 'Configurações',
        status: 'Gravando',
        open: 'Abrir'
      }),
      'switching to Portuguese in Settings redraws the interface while recording'
    )
    check(
      await switchLanguage(page, {
        language: 'en',
        settings: 'Settings',
        status: 'Recording',
        open: 'Open'
      }),
      'and switching back to English too'
    )
    check((await recording(page))?.id === first.id && (await elapsed(page)) >= before.sec, 'the same meeting is still recording')
    check(
      await passes(page.waitFor(`window.marola.getMeeting(${first.id}).then((m) => m.segments.length > ${before.segments})`, 30_000)),
      'speech keeps being transcribed after the language changes'
    )
    await page.waitFor(`window.marola.getMeeting(${first.id}).then((m) => m.segments.length >= 2)`, 30_000)

    // 1. Another Meet room: switches by itself.
    appendFileSync(switchFile, `${OTHER_MEET}\n`)
    await page.waitFor(`window.marola.listMeetings().then((list) => list.some((m) => m.endedAt === null && m.id !== ${first.id}))`, 20_000)
    const second = await recording(page)
    const previous = (await meetings(page)).find((m) => m.id === first.id)
    check(previous && !previous.live, `the previous meeting stopped (${first.id})`)
    check(second.title === 'Call B', `the new one records with the title of the call: "${second.title}"`)
    check(await passes(page.waitFor("!!document.querySelector('#call-switched')", 5_000)), 'the recording screen reports the switch')
    // The alert goes away by itself in 20 s: look at it before waiting for the notes.
    const popup = await connect(true)
    await popup.waitFor("!!document.querySelector('#call-discard')", 10_000).catch(async (error) => {
      console.error('alert on screen:', await popup.evaluate("document.visibilityState + ' | ' + document.body.innerText"))
      throw error
    })
    const switched = await popup.evaluate("document.querySelector('#call-banner').textContent")
    check(switched.includes('Now recording: Call B'), `alert: "${switched}"`)
    await popup.shot('switch-1-now-recording')
    check(
      await passes(page.waitFor(`window.marola.getMeeting(${first.id}).then((m) => m.notes !== null)`, 30_000)),
      'the previous meeting got its notes'
    )
    await popup.evaluate("document.querySelector('#call-discard').click()")
    await page.waitFor(`window.marola.listMeetings().then((list) => !list.some((m) => m.id === ${second.id}))`, 20_000)
    check(!(await recording(page)), '"Do not record" stops and deletes the new one')
    check((await meetings(page)).some((m) => m.id === first.id), 'the previous one is still saved')

    // 2. Without the call screen: it asks.
    await page.waitFor("!!document.querySelector('#meeting-toggle')", 10_000)
    await page.evaluate("document.querySelector('#meeting-toggle').click()")
    await page.waitFor(RECORDING, 30_000)
    const third = await recording(page)
    appendFileSync(switchFile, '-\n')
    await popup.waitFor("!!document.querySelector('#call-same')", 15_000)
    const asked = await popup.evaluate("document.querySelector('#call-banner').textContent")
    check(asked.includes('Did the call change?'), `question: "${asked}"`)
    await popup.shot('switch-2-question')
    await popup.evaluate("document.querySelector('#call-same').click()")
    await sleep(2_000)
    check((await recording(page))?.id === third.id, '"Same call" keeps recording in the same meeting')
    appendFileSync(switchFile, '-\n')
    await popup.waitFor("!!document.querySelector('#call-split')", 15_000)
    await popup.evaluate("document.querySelector('#call-split').click()")
    const split = await passes(
      page.waitFor(`window.marola.listMeetings().then((list) => list.some((m) => m.endedAt === null && m.id !== ${third.id}))`, 20_000)
    )
    check(split, '"Split" moves the recording to a new meeting')
    popup.close()
    await page.evaluate("document.querySelector('#meeting-toggle').click()")
    await page
      .waitFor("!!document.querySelector('#meeting-view') || document.querySelector('#meeting-toggle')?.textContent.includes('Start')", 30_000)
      .catch(() => undefined)
    page.close()
  } catch (error) {
    fail(error)
  } finally {
    await stopApp(app)
    rmSync(tmp, { recursive: true, force: true })
  }
  finish('call switch')
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
