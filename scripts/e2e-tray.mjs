// End-to-end test of Marola only in the menu bar and of the call alert that waits for the person to join
// (Teams in Chrome opens the microphone on the join screen, so the alert must outlast it). With the same
// fakes as e2e-live:
// 1. First call, with the window open: the alert shows up, without a countdown, and the X closes it.
// 2. The app window closes as with the red button (its `close`, through the inspector of the main
//    process): it leaves the screen and the app leaves the Dock.
// 3. Some idle time (10 s; MAROLA_E2E_TRAY_IDLE_S=360 goes past the 5 minutes after which Chromium
//    throttles hidden pages harder) and the second call: the alert has to be on screen for macOS, its page
//    has to paint, and it is still there after 25 s. The person gives up on the call (Chrome releases the
//    microphone): the alert goes away.
// 4. Third call: "Record" in the alert starts with the window closed, and the alert confirms it.
// 5. The call ends: recording stops by itself and the notes come out, still with the window closed.
// Usage: npm run e2e:tray  (builds first; needs npm run sample:ptbr)
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { connect as connectDevTools, sleep } from './lib/devtools.mjs'
import { cutClips, launchApp, passes, reporter, stopApp } from './lib/e2e.mjs'
import { windowsOf } from './lib/windows.mjs'

const PORT = 9344
const INSPECT_PORT = 9345
// With MAROLA_E2E_SHOTS=<folder>, keeps screenshots of the alert.
const SHOTS = process.env.MAROLA_E2E_SHOTS ? path.resolve(process.env.MAROLA_E2E_SHOTS) : null
// Without `popup`, the app window; with it, the floating window of the call alert.
const connect = (popup = false) =>
  connectDevTools({ port: PORT, shotsDir: SHOTS, match: (t) => t.url.includes('#call-alert') === popup && !t.url.includes('#dictation') })
// Expressions in the main process. The app window is the one without `#` in its address.
const ELECTRON = "process.mainModule.require('electron')"
const MAIN_WINDOW = `${ELECTRON}.BrowserWindow.getAllWindows().find((w) => !w.webContents.getURL().includes('#'))`
const IDLE_SEC = Number(process.env.MAROLA_E2E_TRAY_IDLE_S ?? 10)
// The alert window in macOS (src/main/call-popup.ts): 424 x 100.
const isPopup = (w) => w.width === 424 && w.height === 100
// The page paints: requestAnimationFrame only runs in a page that produces frames.
const PAINTS = 'new Promise((resolve) => requestAnimationFrame(() => resolve(true)))'

async function main() {
  const tmp = mkdtempSync(path.join(os.tmpdir(), 'marola-tray-'))
  // While the file exists, the fake Chrome is using the microphone (scripts/fake-call-watch.sh).
  const callFile = path.join(tmp, 'call')
  const clips = cutClips(tmp, { mic: [0, 22], system: [22, 22] })
  const app = launchApp({
    tmp,
    clips,
    port: PORT,
    electronArgs: [`--inspect=${INSPECT_PORT}`],
    env: {
      MAROLA_FAKE_CALL_FILE: callFile,
      // Confirmation and countdown at the end of the call, shorter than the real ones (2 s and 5 s).
      MAROLA_CALL_END_CONFIRM_MS: '500',
      MAROLA_CALL_END_COUNTDOWN_MS: '3000'
    }
  })
  const { check, fail, finish } = reporter()
  const live = (page) => page.evaluate('window.marola.listMeetings().then((list) => list.find((m) => m.endedAt === null)?.id ?? null)')
  // The alert on screen for macOS, waiting up to `timeoutMs`.
  const popupOnScreen = async (timeoutMs) => {
    const deadline = Date.now() + timeoutMs
    do {
      if ((await windowsOf(app.pid)).some((w) => isPopup(w) && w.onScreen && w.alpha > 0)) return true
      await sleep(250)
    } while (Date.now() < deadline)
    return false
  }
  const paints = (popup) => Promise.race([popup.evaluate(PAINTS).catch(() => false), sleep(3_000).then(() => false)])

  try {
    const page = await connect()
    await page.waitFor("!!document.querySelector('#new-meeting')", 30_000)
    const main = await connectDevTools({ port: INSPECT_PORT, type: 'node', match: () => true, what: 'the main process' })

    // 1. First call, with the window open: the alert shows up, without a countdown, and the X closes it.
    writeFileSync(callFile, '')
    const popup = await connect(true)
    check(await passes(popup.waitFor("!!document.querySelector('#call-record')", 15_000)), 'first call: the alert reached its page')
    check(await popupOnScreen(5_000), 'first call: the alert is on screen')
    check(!(await popup.evaluate("!!document.querySelector('.animate-countdown')")), 'the microphone alert has no countdown')
    await popup.evaluate("document.querySelector('#call-dismiss').click()")
    await sleep(1_000)
    check(!(await popupOnScreen(0)), 'the X closes the alert')
    rmSync(callFile)

    // 2. Close the window as with the red button.
    await main.evaluate(`${MAIN_WINDOW}.close()`)
    check(!(await main.evaluate(`${MAIN_WINDOW}.isVisible()`)), 'the window closed')
    check(!(await main.evaluate(`${ELECTRON}.app.dock.isVisible()`)), 'the app left the Dock')

    // 3. Idle time, only in the menu bar, and the second call, which takes long to join and gives up.
    console.log(`window closed; ${IDLE_SEC} s with the alert hidden before the second call...`)
    await sleep(IDLE_SEC * 1000)
    writeFileSync(callFile, '')
    check(await passes(popup.waitFor("!!document.querySelector('#call-record')", 15_000)), 'second call: the alert reached its page')
    const onScreen = await popupOnScreen(5_000)
    const state = await main.evaluate(
      `(() => { const w = ${ELECTRON}.BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('#call-alert'));` +
        ` return { visible: w?.isVisible(), hidden: ${ELECTRON}.app.isHidden() } })()`
    )
    check(
      onScreen,
      `second call: the alert is on screen (Electron: window ${state.visible ? 'visible' : 'not visible'}, app ${state.hidden ? 'hidden' : 'not hidden'})`
    )
    check(await paints(popup), `second call: the alert page paints (page ${await popup.evaluate('document.visibilityState')})`)
    await popup.shot('tray-1-alert')
    console.log('waiting 25 s on the join screen...')
    await sleep(25_000)
    check(await popupOnScreen(0), 'after 25 s the alert is still on screen')
    rmSync(callFile)
    await sleep(1_500)
    check(!(await popupOnScreen(0)), 'gave up on the call (Chrome released the microphone): the alert goes away')

    // 4. Third call: record from the alert, with the window closed.
    writeFileSync(callFile, '')
    check(await passes(popup.waitFor("!!document.querySelector('#call-record')", 15_000)), 'third call: the alert reached its page')
    await popup.evaluate("document.querySelector('#call-record').click()")
    check(
      await passes(page.waitFor('window.marola.listMeetings().then((list) => list.some((m) => m.endedAt === null))', 30_000)),
      'recording started'
    )
    const id = await live(page)
    check(
      await passes(popup.waitFor("!!document.querySelector('#call-banner')?.textContent.includes('Recording started')", 5_000)),
      'the alert confirms "Recording started"'
    )
    check(await popupOnScreen(5_000), 'the confirmation is on screen')
    check(!(await main.evaluate(`${MAIN_WINDOW}.isVisible()`)), 'the window is still closed')
    if (id !== null) {
      check(
        await passes(page.waitFor(`window.marola.getMeeting(${id}).then((m) => m.segments.length >= 1)`, 60_000)),
        'speech went into the transcript'
      )
    }

    // 5. The call ends: it stops by itself and generates the notes.
    rmSync(callFile)
    if (id !== null) {
      check(
        await passes(page.waitFor(`window.marola.getMeeting(${id}).then((m) => m.endedAt !== null)`, 20_000)),
        'recording stopped by itself at the end of the call'
      )
      check(await passes(page.waitFor(`window.marola.getMeeting(${id}).then((m) => m.notes !== null)`, 60_000)), 'the notes came out')
    }
    check(!(await main.evaluate(`${MAIN_WINDOW}.isVisible()`)), 'the window stayed closed from start to finish')
    popup.close()
    main.close()
    page.close()
  } catch (error) {
    fail(error)
  } finally {
    await stopApp(app)
    rmSync(tmp, { recursive: true, force: true })
  }
  finish('app only in the menu bar')
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
