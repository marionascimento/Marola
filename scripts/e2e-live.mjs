// End-to-end test, without asking macOS for permissions or using any AI quota:
// - microphone: Chromium uses a WAV as a fake microphone;
// - system audio: scripts/fake-audio-tap.sh stands in for marola-audio-tap;
// - notes and questions: scripts/fake-claude.mjs stands in for the claude CLI;
// - diarization: scripts/fake-diarizer.sh stands in for marola-diarizer;
// - calendar and call alert: scripts/fake-calendar.sh (a daily happening now) and
//   scripts/fake-call-watch.sh (Chrome opens the microphone a few seconds later and releases it when
//   the test says so); the alert shows up in the floating window, found by its address (#call-alert);
// - Meet tiles: scripts/fake-meet-speakers.sh (Eddy speaking at the start);
// - dictation: scripts/fake-dictation.mjs stands in for marola-dictation (the key, the focused field
//   and the paste);
// - database: a temporary folder (MAROLA_DATA_DIR), with the interface in English.
// Each channel plays a different part of samples/meeting-ptbr.wav; the speech is in Portuguese, which
// also covers the search that ignores accents. The test, in order:
// - drags the edge of the sidebar, creates a folder and a note template through the interface, picks the
//   template and writes a note before recording;
// - waits for the call alert and records from it, uses the calendar suggestion (title and participants)
//   and writes a note during the meeting;
// - ends the call (recording stops by itself after the countdown) and checks the saved transcript (each
//   line in the right channel), the generated notes (with the created template and the person's notes),
//   the folder, the history, the search and the questions (in a meeting, in the folder and in all);
// - checks the tasks (one in each list, mark as done, sort), edits and restores a built-in template,
//   deletes the folder (the meeting stays) and accepts the folder suggested with the new notes;
// - continues the meeting (records into it again, as after a dropped call) and deletes it from the list;
// - turns on dictation and dictates (hold the key, speak, release: the text goes to the focused field and
//   to the history), and quits the app the normal way, requiring exit code 0.
// Usage: npm run e2e  (builds first; needs npm run sample:ptbr)
// With MAROLA_E2E_ECHO=1 the microphone plays the same part as the system audio, like the voices of the
// participants leaking from the speakers, and nothing may be left in the microphone channel.
// With MAROLA_E2E_APP=dist/mac-arm64/Marola.app the test runs the packaged app.
import { appendFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { connect as connectDevTools, setField, sleep } from './lib/devtools.mjs'
import { cutClips, launchApp } from './lib/e2e.mjs'
import { windowsOf } from './lib/windows.mjs'

const PORT = 9341
const ECHO = process.env.MAROLA_E2E_ECHO === '1'
const PACKAGED_APP = process.env.MAROLA_E2E_APP ? path.resolve(process.env.MAROLA_E2E_APP) : null
// Parts of samples/meeting-ptbr.wav and words in them that Parakeet gets right.
const SYSTEM = { fromSec: 22, durationSec: 22, expected: ['almoço', 'setembro', 'orçamento'] }
const CHANNELS = {
  mic: ECHO ? { ...SYSTEM, expected: [] } : { fromSec: 0, durationSec: 22, expected: ['pessoal', 'daily', 'integração', 'relatórios'] },
  system: SYSTEM
}

// Without `popup`, the app window; with it, the floating window of the call alert.
const connect = (popup = false) =>
  connectDevTools({ port: PORT, match: (t) => t.url.includes('#call-alert') === popup && !t.url.includes('#dictation') })

async function main() {
  const tmp = mkdtempSync(path.join(os.tmpdir(), 'marola-e2e-'))
  const callEndFile = path.join(tmp, 'call-end')
  const dictationKeys = path.join(tmp, 'dictation-keys')
  const dictationPaste = path.join(tmp, 'dictation-paste')
  // The only native executable the test really uses (the others are the fakes in scripts/).
  if (PACKAGED_APP && !existsSync(path.join(PACKAGED_APP, 'Contents', 'Resources', 'marola-transcriber'))) {
    throw new Error('the packaged app has no marola-transcriber in Resources')
  }
  const clips = cutClips(
    tmp,
    Object.fromEntries(Object.entries(CHANNELS).map(([channel, { fromSec, durationSec }]) => [channel, [fromSec, durationSec]]))
  )
  const app = launchApp({
    tmp,
    clips,
    port: PORT,
    packagedApp: PACKAGED_APP,
    env: {
      MAROLA_FAKE_CALL_END_FILE: callEndFile,
      // Confirmation and countdown at the end of the call, shorter than the real ones (2 s and 5 s).
      MAROLA_CALL_END_CONFIRM_MS: '500',
      MAROLA_CALL_END_COUNTDOWN_MS: '3000',
      MAROLA_FAKE_DICTATION_KEYS: dictationKeys,
      MAROLA_FAKE_DICTATION_PASTE: dictationPaste,
      // Time for the test to create the folder and the template before the call alert.
      MAROLA_FAKE_CALL_DELAY: '8'
    }
  })
  const exited = new Promise((resolve) => app.on('exit', (code, signal) => resolve({ code, signal })))

  try {
    const page = await connect()
    // The app opens on the home screen, with the calendar.
    await page.waitFor("document.querySelector('#agenda')?.textContent.includes('Team daily')", 20_000)
    // Sidebar width by its edge, with real mouse events: dragging 100 px widens it and the width is
    // saved; a double click goes back to the default. The app may be busy opening: wait for the width to
    // get there instead of a fixed time.
    const sidebarWidth = "Math.round(document.querySelector('#sidebar').getBoundingClientRect().width)"
    const settled = (width) =>
      page
        .waitFor(`${sidebarWidth} === ${width} && localStorage.getItem('marola:sidebar-width') === '${width}'`, 5_000)
        .then(() => true, () => false)
    const edge = await page.evaluate(`(() => {
      const r = document.querySelector('#sidebar-resize').getBoundingClientRect()
      return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }
    })()`)
    const resized = { before: await page.evaluate(sidebarWidth) }
    await page.mouse('mousePressed', edge.x, edge.y)
    await page.mouse('mouseMoved', edge.x + 50, edge.y)
    await page.mouse('mouseMoved', edge.x + 100, edge.y)
    await page.mouse('mouseReleased', edge.x + 100, edge.y)
    resized.dragged = await settled(resized.before + 100)
    for (const clickCount of [1, 2]) {
      await page.mouse('mousePressed', edge.x + 100, edge.y, clickCount)
      await page.mouse('mouseReleased', edge.x + 100, edge.y, clickCount)
    }
    resized.reset = await settled(256)
    resized.after = await page.evaluate(sidebarWidth)
    // New folder from the "+" in the sidebar: the app opens the created folder.
    await page.evaluate("document.querySelector('#folder-new').click()")
    await page.waitFor("!!document.querySelector('#folder-dialog')", 5_000)
    await page.evaluate(setField('#folder-name', 'Architecture'))
    await page.evaluate(setField('#folder-description', 'Architecture discussions'))
    await page.evaluate("document.querySelector('#folder-save').click()")
    await page.waitFor("!!document.querySelector('#folder-view')", 5_000)
    const [folder] = await page.evaluate('window.marola.listFolders()')
    // New template on the templates screen: context and one section, saved by themselves.
    await page.evaluate("document.querySelector('#nav-templates').click()")
    await page.waitFor("!!document.querySelector('#templates')", 5_000)
    await page.evaluate("document.querySelector('#template-new').click()")
    await page.waitFor("!!document.querySelector('#template-name')", 5_000)
    await page.evaluate(setField('#template-name', 'Technical committee'))
    await page.evaluate(setField('#template-context', 'Meeting of the technical architecture committee.'))
    await page.evaluate(setField('[data-section-title="0"]', 'Decisions'))
    await page.evaluate(setField('[data-section-instructions="0"]', 'Each technical decision with its reason and risks.'))
    await page.waitFor(
      "window.marola.listTemplates().then((l) => l.some((t) => t.name === 'Technical committee' && t.sections[0]?.title === 'Decisions'))",
      5_000
    )
    const custom = (await page.evaluate('window.marola.listTemplates()')).find((t) => t.name === 'Technical committee')
    // "New meeting" leads to the recording screen, with the template chosen before starting.
    await page.evaluate("document.querySelector('#new-meeting').click()")
    await page.waitFor("!!document.querySelector('#meeting-toggle')", 20_000)
    await page.evaluate("(() => { const c = document.querySelector('#system-audio'); if (!c.checked) c.click() })()")
    // "Manage templates…" in the picker opens the dialog; "Apply template" picks the created one.
    await page.evaluate(setField('#live-template', 'manage'))
    await page.waitFor(`!!document.querySelector('#templates-dialog [data-template="${custom?.id}"]')`, 5_000)
    await page.evaluate(`document.querySelector('#templates-dialog [data-template="${custom.id}"]').click()`)
    await page.evaluate("document.querySelector('#template-apply').click()")
    await page.waitFor(`document.querySelector('#live-template')?.value === '${custom.id}'`, 5_000)
    // The folder is not chosen here: it comes from the calendar account when the daily is used.
    // A note written before starting has to end up in the meeting.
    await page.evaluate(setField('#my-notes-input', 'Deploy postponed to Friday'))
    // Chrome opened the microphone during the daily: the alert shows up in a floating window, outside the
    // app window. It does not link the call to the event; the recording screen suggests the daily (the
    // declined "Following:" one is left out) and the person chooses.
    const popup = await connect(true)
    await popup.waitFor("!!document.querySelector('#call-banner')", 20_000)
    const banner = await popup.evaluate("document.querySelector('#call-banner').textContent")
    const bannerInApp = await page.evaluate("!!document.querySelector('#call-banner')")
    await popup.evaluate("document.querySelector('#call-record').click()")
    await page.waitFor("document.querySelector('#meeting-status').textContent.startsWith('Recording')", 30_000)
    // Once recording, the alert confirms it (the app window does not come to the front: scripts/e2e-tray.mjs
    // checks that with it hidden) and goes away by itself in 8 s (its window, 424 x 100, leaves the screen).
    const confirmed = await popup
      .waitFor("!!document.querySelector('#call-banner')?.textContent.includes('Recording started') && !!document.querySelector('#call-open')", 5_000)
      .then(() => true, () => false)
    const popupGone =
      (await popup.waitFor("!document.querySelector('#call-banner')", 12_000).then(() => true, () => false)) &&
      (await sleep(1_000), !(await windowsOf(app.pid)).some((w) => w.onScreen && w.width === 424 && w.height === 100))
    popup.close()
    const untitled = await page.evaluate("document.querySelector('#meeting-title').value === ''")
    await page.waitFor("document.querySelector('#event-suggestion')?.textContent.includes('Team daily')", 10_000)
    // Simultaneous meetings: the daily comes first because of the tiles (Eddy and Flo are invited to it), and
    // "Another meeting" shows the review, which started before the recording.
    const suggestionReason = await page
      .waitFor("document.querySelector('#event-suggestion')?.textContent.includes('2 of 2 people on the call invited')", 10_000)
      .then(() => true, () => false)
    await page.evaluate("document.querySelector('#event-other').click()")
    const otherEvents = await page.evaluate("[...document.querySelectorAll('#event-suggestion [role=menuitem]')].map((item) => item.textContent)")
    await page.evaluate("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))")
    await page.evaluate("document.querySelector('#event-use').click()")
    // The folder comes by itself, from the calendar account, with the reason next to it.
    const autoFolder = await page
      .waitFor(
        `document.querySelector('#live-folder')?.value === '${folder.id}' && !!document.querySelector('#folder-reason')?.textContent.includes('from the Architecture calendar account')`,
        5_000
      )
      .then(() => true, () => false)
    // Once chosen by the person, the folder no longer changes with another event (picked from the calendar
    // button).
    const pickFromAgenda = async (title) => {
      await page.evaluate("document.querySelector('#agenda-pick').click()")
      await page.evaluate(`[...document.querySelectorAll('[role=menuitem]')].find((item) => item.textContent.includes('${title}')).click()`)
      await page.waitFor(`document.querySelector('#meeting-title').value === '${title}'`, 5_000)
    }
    await page.evaluate(setField('#live-folder', ''))
    await pickFromAgenda('Architecture review')
    await sleep(500)
    const folderKept = await page.evaluate("document.querySelector('#live-folder').value === '' && !document.querySelector('#folder-reason')")
    await pickFromAgenda('Team daily')
    await page.evaluate(setField('#live-folder', String(folder.id)))
    // A note written while recording is saved as the person types.
    await page.evaluate(setField('#my-notes-input', 'Deploy postponed to Friday\nAsk about Initech'))
    const waitSec = Math.max(...Object.values(CHANNELS).map((c) => c.durationSec)) + 4
    console.log(`recording; waiting for ${waitSec} s of audio in both channels...`)
    // While recording, the partial text of whoever is speaking has to show up.
    let partialsSeen = 0
    for (let elapsed = 0; elapsed < waitSec * 1000; elapsed += 500) {
      partialsSeen = Math.max(partialsSeen, await page.evaluate("document.querySelectorAll('#partials li').length"))
      await sleep(500)
    }
    // End of the call: Chrome releases the microphone, the screen shows the countdown and recording stops by
    // itself; the app then opens the saved meeting and generates the notes.
    writeFileSync(callEndFile, '')
    const callEndedSeen = await page
      .waitFor("document.querySelector('#call-ended')?.textContent.includes('The call ended')", 10_000)
      .then(() => true, () => false)
    // The title shows up before the notes (it comes from the calendar): wait for the notes themselves.
    await page.waitFor(
      ECHO
        ? "!!document.querySelector('#meeting-view') && !document.querySelector('#notes-status')?.textContent.includes('Generating')"
        : "document.querySelector('#notes-title')?.textContent === 'Team daily' && !!document.querySelector('#notes')?.innerText.includes('Fake notes')",
      60_000
    )
    // Diarization and the Meet names arrive after the meeting opens (without notes, in echo mode, nothing
    // else waits for them).
    await page
      .waitFor("[...document.querySelectorAll('#transcript li')].some((li) => li.textContent.includes('Eddy'))", 20_000)
      .catch(() => undefined)

    const items = await page.evaluate(
      "[...document.querySelectorAll('#transcript li')].map((li) => ({ channel: li.dataset.channel, text: li.textContent }))"
    )
    // The action items of the notes show up in the meeting with something to check (they are its tasks).
    const meetingTasks = await page.evaluate("document.querySelectorAll('#meeting-tasks li[data-task]').length")
    // The details panel collapses and opens again, and each of its sections opens and closes by its title.
    const details = await page.evaluate(`(async () => {
      const wait = () => new Promise((resolve) => setTimeout(resolve, 400))
      const width = () => Math.round(document.querySelector('#meeting-details').getBoundingClientRect().width)
      const height = () => Math.round(document.querySelector('#details-info').getBoundingClientRect().height)
      const open = width()
      document.querySelector('#details-toggle').click()
      await wait()
      const closed = width()
      document.querySelector('#details-toggle').click()
      await wait()
      const reopened = width()
      const sectionOpen = height()
      document.querySelector('#details-info-toggle').click()
      await wait()
      const sectionClosed = height()
      document.querySelector('#details-info-toggle').click()
      await wait()
      return { open, closed, reopened, sectionOpen, sectionClosed, sectionReopened: height() }
    })()`)
    const notesText = await page.evaluate("document.querySelector('#notes')?.innerText ?? ''")
    const searchAccented = await page.evaluate("window.marola.listMeetings('orçamento')")
    const searchPlain = await page.evaluate("window.marola.listMeetings('orcamento')")
    const searchMissing = await page.evaluate("window.marola.listMeetings('wordthatdoesnotexist')")
    const searchMyNotes = await page.evaluate("window.marola.listMeetings('initech')")
    const minePoints = await page.evaluate("[...document.querySelectorAll('#notes li[data-mine=\"true\"]')].map((li) => li.textContent)")
    // A question through the interface: the answer shows up while it is written and is saved at the end.
    await page.evaluate(setField('#chat-input', 'What was agreed?'))
    await page.evaluate("document.querySelector('#chat-send').click()")
    const streamed = await page
      .waitFor("document.querySelector('#chat li[data-role=\"pending\"]')?.textContent.startsWith('Fake answer')", 10_000)
      .then(() => true, () => false)
    await page.waitFor("!!document.querySelector('#chat li[data-role=\"assistant\"]')", 20_000)
    const answer = await page.evaluate("document.querySelector('#chat li[data-role=\"assistant\"]').textContent")
    const pageText = await page.evaluate('document.body.innerText')
    // In the sidebar recents, a meeting without a folder gets the "no folder" icon and loses it when it is
    // back in the folder.
    const [recorded] = await page.evaluate('window.marola.listMeetings()')
    const recentUnfiled = `document.querySelector('#recent-list [data-recent="${recorded.id}"]')?.hasAttribute('data-unfiled')`
    const unfiledMark = { inFolder: await page.evaluate(recentUnfiled) }
    await page.evaluate(setField('#meeting-folder', ''))
    unfiledMark.without = await page.waitFor(recentUnfiled, 5_000).then(() => true, () => false)
    await page.evaluate(setField('#meeting-folder', String(folder.id)))
    unfiledMark.back = await page.waitFor(`!${recentUnfiled}`, 5_000).then(() => true, () => false)
    // The folder in the sidebar shows the meeting, and a question to the folder only covers its meetings.
    await page.evaluate(`document.querySelector('#folder-list [data-folder="${folder.id}"] button').click()`)
    await page.waitFor("!!document.querySelector('#folder-meeting-list [data-meeting]')", 10_000)
    const inFolder = await page.evaluate("document.querySelectorAll('#folder-meeting-list [data-meeting]').length")
    await page.evaluate(setField('#chat-input', 'What is still pending?'))
    await page.evaluate("document.querySelector('#chat-send').click()")
    await page.waitFor("!!document.querySelector('#chat li[data-role=\"assistant\"]')", 20_000)
    const folderAnswer = await page.evaluate("document.querySelector('#chat li[data-role=\"assistant\"]').textContent")
    // Tasks: one in each list, in the folder of the meeting. Marking mine as done takes it off the list;
    // "Waiting on" in the one to sort moves it to that list.
    let tasksSeen = null
    if (!ECHO) {
      await page.evaluate("document.querySelector('#nav-tasks').click()")
      await page.waitFor("!!document.querySelector('#tasks-list [data-task]')", 10_000)
      const tabs = await page.evaluate("[...document.querySelectorAll('[id^=tasks-tab-]')].map((tab) => tab.textContent)")
      const mine = await page.evaluate(
        `[...document.querySelectorAll('#tasks-list section[data-folder="${folder.id}"] [data-task]')].map((li) => li.textContent)`
      )
      await page.evaluate("document.querySelector('#tasks-list [data-task] .task-check').click()")
      await page.waitFor("!document.querySelector('#tasks-list [data-task]')", 5_000)
      await page.evaluate("document.querySelector('#tasks-tab-triage').click()")
      await page.waitFor("!!document.querySelector('#tasks-list [data-task] .task-follow')", 5_000)
      await page.evaluate("document.querySelector('#tasks-list [data-task] .task-follow').click()")
      await page.waitFor("!document.querySelector('#tasks-list [data-task]')", 5_000)
      tasksSeen = {
        tabs,
        mine,
        follow: (await page.evaluate("window.marola.listTasks({ kind: 'follow' })")).map((task) => task.text),
        done: (await page.evaluate("window.marola.listTasks({ status: 'done' })")).map((task) => task.text),
        open: await page.evaluate('window.marola.openTaskCount()')
      }
    }
    // The history is on the home screen.
    await page.evaluate("document.querySelector('#nav-home').click()")
    await page.waitFor("!!document.querySelector('#meeting-list [data-meeting]')", 10_000)
    const listed = await page.evaluate("document.querySelectorAll('#meeting-list [data-meeting]').length")
    // Manual editing: the new title applies to the meeting and to the list.
    const [saved] = await page.evaluate('window.marola.listMeetings()')
    await page.evaluate(`window.marola.updateMeeting(${saved.id}, { title: 'Edited daily' })`)
    const edited = await page.evaluate(`window.marola.getMeeting(${saved.id})`)
    const chat = await page.evaluate(`window.marola.listChat(${saved.id})`)
    const askAll = await page.evaluate("window.marola.askChat(null, 'Which tasks are mine?')")
    const [listedAfterEdit] = await page.evaluate('window.marola.listMeetings()')
    // Edit a built-in template and restore it; deleting the folder does not delete the meeting.
    await page.evaluate(
      "window.marola.saveTemplate({ id: 'daily', name: 'Edited daily', icon: 'calendar-check', context: 'One section per person, always.', sections: [] })"
    )
    const dailyEdited = (await page.evaluate('window.marola.listTemplates()')).find((t) => t.id === 'daily')
    await page.evaluate("window.marola.restoreTemplate('daily')")
    const dailyRestored = (await page.evaluate('window.marola.listTemplates()')).find((t) => t.id === 'daily')
    await page.evaluate(`window.marola.deleteFolder(${folder.id})`)
    const afterFolderDelete = await page.evaluate(`window.marola.getMeeting(${saved.id})`)
    // Without a folder, generating the notes again brings the folder suggestion (the fake claude suggests the
    // first folder it gets); "Move" puts the meeting in it. Tasks already changed stay as they are.
    let suggestion = null
    if (!ECHO) {
      const costs = await page.evaluate("window.marola.createFolder({ name: 'Costs', description: 'Budget', icon: 'folder', color: 'graphite' })")
      await page.evaluate(`document.querySelector('#meeting-list [data-meeting="${saved.id}"]').click()`)
      await page.waitFor("!!document.querySelector('button[aria-label=\"Generate the notes again\"]')", 10_000)
      await page.evaluate("document.querySelector('button[aria-label=\"Generate the notes again\"]').click()")
      const shown = await page
        .waitFor("document.querySelector('#folder-suggestion')?.textContent.includes('Costs')", 30_000)
        .then(() => true, () => false)
      if (shown) await page.evaluate("document.querySelector('#folder-suggestion-accept').click()")
      await page.waitFor(`window.marola.getMeeting(${saved.id}).then((m) => m.folderId === ${costs.id})`, 5_000).catch(() => undefined)
      suggestion = {
        shown,
        folderId: (await page.evaluate(`window.marola.getMeeting(${saved.id})`)).folderId,
        costs: costs.id,
        tasks: (await page.evaluate("window.marola.listTasks({ status: 'all' })")).map((task) => `${task.kind}/${task.status}`).sort()
      }
      await page.evaluate("document.querySelector('#nav-home').click()")
      await page.waitFor("!!document.querySelector('#meeting-list [data-meeting]')", 10_000)
    }
    // "Continue" in an ended meeting (the call dropped and the person came back): records into it again, with
    // the earlier transcript on screen; new segments come after the earlier ones, new participants are
    // numbered after the earlier ones, and the notes are generated again with everything.
    let continued = null
    if (!ECHO) {
      const before = await page.evaluate(`window.marola.getMeeting(${saved.id})`)
      const notesFrom = (meeting) => Number(/from (\d+) lines/.exec(meeting.notes?.summary ?? '')?.[1] ?? 0)
      await page.evaluate(`document.querySelector('#meeting-list [data-meeting="${saved.id}"]').click()`)
      await page.waitFor("!!document.querySelector('#meeting-continue')", 10_000)
      await page.evaluate("document.querySelector('#meeting-continue').click()")
      await page.waitFor("document.querySelector('#meeting-status')?.textContent.startsWith('Recording')", 30_000)
      const shown = await page.evaluate("document.querySelectorAll('#transcript li').length")
      console.log('continuing the meeting; recording for 14 s...')
      await sleep(14_000)
      await page.evaluate("document.querySelector('#meeting-toggle').click()")
      await page
        .waitFor(
          `window.marola.getMeeting(${saved.id}).then((m) => !!m.speakerNames['3'] && Number(/from (\\d+) lines/.exec(m.notes?.summary ?? '')?.[1]) > ${notesFrom(before)})`,
          60_000
        )
        .catch(() => undefined)
      const after = await page.evaluate(`window.marola.getMeeting(${saved.id})`)
      const lastSec = Math.max(...before.segments.map((segment) => segment.endSec))
      const fresh = after.segments.filter((segment) => segment.startSec > lastSec)
      continued = {
        shown: shown === before.segments.length,
        meetings: (await page.evaluate('window.marola.listMeetings()')).length,
        fresh: fresh.length > 0 && fresh.length === after.segments.length - before.segments.length,
        speakers: [...new Set(fresh.filter((segment) => segment.channel === 'system').map((segment) => segment.speaker))],
        names: after.speakerNames,
        ended: after.endedAt > before.endedAt,
        notes: [notesFrom(before), notesFrom(after)]
      }
      await page.evaluate("document.querySelector('#nav-home').click()")
      await page.waitFor("!!document.querySelector('#meeting-list [data-meeting]')", 10_000)
    }
    // Deleting with the trash button of the list, with the confirmation.
    await page.evaluate("document.querySelector('#meeting-list button[aria-label^=\"Delete\"]').click()")
    await page.waitFor("!!document.querySelector('#confirm-action')", 5_000)
    await page.evaluate("document.querySelector('#confirm-action').click()")
    const deleted = await page
      .waitFor("!document.querySelector('#confirm-action') && !document.querySelector('#meeting-list [data-meeting]')", 5_000)
      .then(() => true, () => false)
    const leftAfterDelete = await page.evaluate('window.marola.listMeetings()')
    // Dictation: turned on through the interface, holds the key for 5 s while the fake microphone plays the
    // sample from the start, and releases. The focused field is in Slack (work chat: no final period).
    await page.evaluate("document.querySelector('#nav-settings').click()")
    await page.waitFor("!!document.querySelector('#dictation-enabled')", 5_000)
    await page.evaluate("document.querySelector('#dictation-enabled').click()")
    const dictationListening = await page
      .waitFor('window.marola.getDictationStatus().then((status) => status.listening)', 10_000)
      .then(() => true, () => false)
    appendFileSync(dictationKeys, 'shortcut down\n')
    await sleep(5000)
    appendFileSync(dictationKeys, 'shortcut up\n')
    let dictated = ''
    for (let waited = 0; waited < 20_000 && !dictated; waited += 250) {
      await sleep(250)
      dictated = existsSync(dictationPaste) ? readFileSync(dictationPaste, 'utf8').trim() : ''
    }
    const [lastDictation] = await page.evaluate('window.marola.listDictations()')
    // The fix the "person" made in the pasted text ("daily" to "Daily") goes into the dictionary.
    const dictationLearned = ECHO
      ? true
      : await page
          .waitFor("window.marola.getSettings().then((s) => s.dictation.dictionary.split('\\n').includes('Daily'))", 5_000)
          .then(() => true, () => false)
    // The trash button in the latest dictations deletes the dictation.
    const dictationDeleted = await page
      .waitFor("!!document.querySelector('#dictation-history .dictation-delete')", 5_000)
      .then(() => page.evaluate("document.querySelector('#dictation-history .dictation-delete').click()"))
      .then(() => page.waitFor('window.marola.listDictations().then((list) => list.length === 0)', 5_000))
      .then(() => page.waitFor("!document.querySelector('#dictation-history')", 5_000))
      .then(() => true, () => false)
    page.close()

    for (const item of items) console.log(`  [${item.channel}] ${item.text}`)
    console.log(`  dictation: ${dictated}`)
    console.log(`  notes: ${notesText.split('\n')[0]}`)
    console.log(`  search "orcamento": ${searchPlain.map((m) => m.match).join(' | ')}`)
    const problems = []
    if (partialsSeen === 0) problems.push('no partial text showed up while recording')
    if (!suggestionReason) problems.push('"On your calendar now" did not give the people on the call as the reason')
    if (!otherEvents?.some((text) => text.includes('Architecture review'))) {
      problems.push(`"Another meeting" did not show the review: ${JSON.stringify(otherEvents)}`)
    }
    if (resized.before !== 256 || !resized.dragged || !resized.reset) {
      problems.push(`dragging the edge of the sidebar: ${JSON.stringify(resized)}`)
    }
    if (unfiledMark.inFolder !== false || !unfiledMark.without || !unfiledMark.back) {
      problems.push(`no-folder icon in the recents: ${JSON.stringify(unfiledMark)}`)
    }
    if (!dictationListening) problems.push('dictation was not listening for the key')
    if (!dictationDeleted) problems.push('the trash button of the latest dictations did not delete the dictation')
    if (!dictationLearned) problems.push('the fix in the pasted text did not go into the dictionary')
    if (
      dictated.split(/\s+/).length < 3 ||
      // Work chat is casual: no final period (an ellipsis stays).
      /[^.]\.$/.test(dictated) ||
      lastDictation?.text !== dictated ||
      lastDictation.status !== 'pasted' ||
      lastDictation.category !== 'work_chat'
    ) {
      problems.push(`dictation: ${JSON.stringify({ dictated, lastDictation })}`)
    }
    if (!autoFolder) problems.push('the folder did not come from the calendar account')
    if (!folderKept) problems.push('the folder chosen by the person changed with another event')
    if (!callEndedSeen) problems.push('the end-of-call countdown did not show up')
    // Diarization: the first system segment belongs to one participant and the later ones to another. The first
    // gets its name from Meet (Eddy was speaking in the tiles); with notes, the second has the name the AI
    // recognized in the conversation (Flo, in the fake claude).
    const system = items.filter((i) => i.channel === 'system')
    const second = ECHO ? 'Participant 2' : 'Flo'
    if (!system[0]?.text.includes('Eddy') || !system.slice(1).some((i) => i.text.includes(second))) {
      problems.push('diarization did not separate the participants in the transcript')
    }
    const expectedNames = ECHO ? '{"1":"Eddy"}' : '{"1":"Eddy","2":"Flo"}'
    if (JSON.stringify(edited.speakerNames) !== expectedNames) {
      problems.push(`participant names (Meet and AI): ${JSON.stringify(edited.speakerNames)}`)
    }
    const tmpLeft = existsSync(path.join(tmp, 'data', 'tmp')) ? readdirSync(path.join(tmp, 'data', 'tmp')) : []
    if (tmpLeft.length > 0) problems.push(`the temporary audio was not deleted: ${tmpLeft.join(', ')}`)
    if (edited.participants !== 'Eddy, Flo, Reed') problems.push(`saved participants: ${edited.participants}`)
    if (edited.template !== custom?.id) problems.push(`saved template: ${edited.template}`)
    if (edited.folderId !== folder?.id) problems.push(`saved folder: ${edited.folderId}`)
    if (inFolder !== 1) problems.push(`the folder shows ${inFolder} meetings, expected 1`)
    if (folderAnswer !== 'Fake answer about the meetings in the folder. Question: What is still pending?') {
      problems.push(`answer to the question about the folder: ${folderAnswer}`)
    }
    if (dailyEdited?.name !== 'Edited daily' || !dailyEdited.modified || dailyRestored?.name !== 'Daily' || dailyRestored.modified) {
      problems.push('editing and restoring the Daily template did not work')
    }
    if (afterFolderDelete.folderId !== null) problems.push('deleting the folder did not take the meeting out of it')
    if (
      !(details.open > 0 && details.closed === 0 && details.reopened === details.open) ||
      !(details.sectionOpen > 0 && details.sectionClosed === 0 && details.sectionReopened === details.sectionOpen)
    ) {
      problems.push(`collapsing the details panel or one of its sections: ${JSON.stringify(details)}`)
    }
    if (!ECHO) {
      if (meetingTasks !== 3) problems.push(`the meeting shows ${meetingTasks} tasks to check, expected 3`)
      const expectedTabs = 'Mine1,Waiting on1,To sort1'
      if (tasksSeen?.tabs.join() !== expectedTabs) problems.push(`task tabs: ${tasksSeen?.tabs.join()}`)
      if (tasksSeen?.mine.length !== 1 || !tasksSeen.mine[0].includes('Review the pull request') || !tasksSeen.mine[0].includes('Team daily')) {
        problems.push(`my tasks in the folder: ${JSON.stringify(tasksSeen?.mine)}`)
      }
      if (tasksSeen?.done.join() !== 'Review the pull request' || tasksSeen.open !== 0) {
        problems.push(`mark as done: done ${JSON.stringify(tasksSeen?.done)}, open ${tasksSeen?.open}`)
      }
      if (tasksSeen?.follow.join() !== 'Prepare the cost summary,Update the API documentation') {
        problems.push(`tasks waiting on others: ${JSON.stringify(tasksSeen?.follow)}`)
      }
      if (!suggestion?.shown || suggestion.folderId !== suggestion.costs) {
        problems.push(`folder suggestion: ${JSON.stringify(suggestion)}`)
      }
      if (suggestion?.tasks.join() !== 'follow/open,follow/open,mine/done') {
        problems.push(`tasks after generating the notes again: ${JSON.stringify(suggestion?.tasks)}`)
      }
      if (
        !continued?.shown ||
        continued.meetings !== 1 ||
        !continued.fresh ||
        continued.speakers.length === 0 ||
        continued.speakers.some((speaker) => Number(speaker) < 3) ||
        continued.names['1'] !== 'Eddy' ||
        continued.names['3'] !== 'Eddy' ||
        !continued.ended ||
        !(continued.notes[1] > continued.notes[0])
      ) {
        problems.push(`continuing the meeting: ${JSON.stringify(continued)}`)
      }
    }
    if (!banner.includes('Meeting detected') || !banner.includes('Google Chrome') || banner.includes('CoreSpeech')) {
      problems.push(`call alert: ${banner}`)
    }
    if (!untitled) problems.push('the recording from the call alert already started with the title of a calendar event')
    if (bannerInApp) problems.push('the call alert showed up inside the app window instead of the floating one')
    if (!confirmed) problems.push('the call alert did not confirm the recording ("Recording started" with "Open")')
    if (!popupGone) problems.push('the recording confirmation was still visible after 8 s')
    if (edited.myNotes !== 'Deploy postponed to Friday\nAsk about Initech') {
      problems.push(`saved notes of the person: ${JSON.stringify(edited.myNotes)}`)
    }
    if (searchMyNotes.length !== 1) problems.push("the search did not find a word from the person's notes")
    if (!streamed) problems.push('the answer did not show up while it was written')
    if (answer !== 'Fake answer about a meeting. Question: What was agreed?') {
      problems.push(`answer to the question about the meeting: ${answer}`)
    }
    if (chat.map((m) => m.role).join() !== 'user,assistant') problems.push('the conversation of the meeting was not saved')
    if (askAll.text !== 'Fake answer about all meetings. Question: Which tasks are mine?') {
      problems.push(`answer to the question about all meetings: ${askAll.text}`)
    }
    // Without notes (echo mode), the title is only in the meeting.
    if ((edited.notes?.title ?? edited.title) !== 'Edited daily' || listedAfterEdit.title !== 'Edited daily') {
      problems.push('the title edit did not apply to the notes and the list')
    }
    if (ECHO) {
      const echoes = items.filter((i) => i.channel === 'mic')
      if (echoes.length > 0) problems.push(`${echoes.length} echoes were left in the microphone channel`)
      // With no lines from "You" the fake claude refuses the transcript; the notes do not count here.
    } else if (!/Fake notes generated from \d+ lines/.test(notesText)) {
      problems.push('the notes did not show up on screen')
    } else if (!notesText.includes('Participants given: Eddy, Flo, Reed')) {
      problems.push('the participants did not reach the AI prompt')
    } else if (!notesText.includes('Template Technical committee')) {
      problems.push('the template created by the person did not reach the AI prompt')
    } else if (minePoints.join() !== 'Deploy postponed to Friday') {
      problems.push(`the person's notes did not become their points in the notes: ${JSON.stringify(minePoints)}`)
    }
    if (listed !== 1) problems.push(`the history shows ${listed} meetings, expected 1`)
    if (!deleted || leftAfterDelete.length !== 0) problems.push('the trash button of the list did not delete the meeting')
    if (searchAccented.length !== 1 || searchPlain.length !== 1) problems.push('the search did not find "orçamento" with and without the accent')
    if (searchMissing.length !== 0) problems.push('the search found a word that does not exist')
    for (const [channel, { expected }] of Object.entries(CHANNELS)) {
      const text = items
        .filter((i) => i.channel === channel)
        .map((i) => i.text)
        .join(' ')
        .toLowerCase()
      const missing = expected.filter((word) => !text.includes(word))
      if (missing.length > 0) problems.push(`channel ${channel} is missing the words: ${missing.join(', ')}`)
    }
    if (/failed|Could not|No permission|Transcribing only the microphone/i.test(pageText)) problems.push('the screen shows an error or a warning')

    app.kill('SIGTERM')
    const { code, signal } = await exited
    if (code !== 0) problems.push(`the app exited with code ${code} (signal ${signal})`)

    if (problems.length > 0) {
      console.error(`FAILED: ${problems.join('; ')}`)
      process.exitCode = 1
    } else {
      console.log(`OK: ${items.length} segments, each channel with the expected words, clean exit`)
    }
  } finally {
    if (app.exitCode === null && app.signalCode === null) app.kill('SIGKILL')
    rmSync(tmp, { recursive: true, force: true })
  }
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
