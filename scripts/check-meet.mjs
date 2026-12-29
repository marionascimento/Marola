// Check of the names from Meet with the real Accessibility API, without a call: opens a page that imitates
// the Meet tiles (scripts/meet-mock.html) in a separate Chrome (temporary profile, without touching the
// person's Chrome), records in .dev/Marola.app and speaks three phrases with two voices, lighting up the
// speaking indicator of whoever "speaks". Checks that the participants and the title are filled in from
// the tiles while recording and that, after diarization, each voice has the right name.
// With --teams (npm run check:teams), the same with a page that imitates Teams in the browser
// (scripts/teams-mock.html); there the tab title does not become the meeting title, which stays empty.
// The buttons of both pages are labeled in Portuguese; with --english, in English.
// Needs the Accessibility permission (without it, the check opens the macOS request and stops). The
// phrases play on the audio output. Uses a temporary database, deleted at the end.
// Usage: npm run check:meet | npm run check:teams  [-- --english]
import { execFile, execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { assertNotRecording, openDevApp, quitDevApp } from './lib/dev-app.mjs'
import { connect as connectDevTools, sleep } from './lib/devtools.mjs'

const ROOT = path.resolve(import.meta.dirname, '..')
const TEAMS = process.argv.includes('--teams')
const MOCK_PAGE = TEAMS ? 'teams-mock.html' : 'meet-mock.html'
const MOCK = `file://${path.join(ROOT, 'scripts', MOCK_PAGE)}${process.argv.includes('--english') ? '?lang=en' : ''}`
const TITLE = TEAMS ? '' : 'Architecture alignment'
const APP_PORT = 9376
const CHROME_PORT = 9374
// Who speaks, the voice of say, the phrase and a word in it that the recognition gets right.
const LINES = [
  ['ana', 'Samantha', 'Good morning. I reviewed the architecture proposal and I think the notes service can stay separate.', 'proposal'],
  ['bruno', 'Daniel', 'I agree, but first we need to measure the cost of the message queue last month.', 'measure'],
  ['ana', 'Samantha', 'Deal. I will collect those numbers and bring them to the meeting on Thursday.', 'thursday']
]
const NAMES = { ana: 'Ana Souza', bruno: 'Bruno Lima' }
// The page of the test Chrome or the app window, by the port of each.
const connect = (port, match) => connectDevTools({ port, match, attempts: 120, pollMs: 150, evaluateTimeoutMs: 15_000, what: 'the page' })
const say = (voice, text) => new Promise((resolve) => execFile('say', ['-v', voice, text], resolve))

async function main() {
  assertNotRecording()
  await quitDevApp(APP_PORT)
  const data = mkdtempSync(path.join(os.tmpdir(), 'marola-meet-'))
  const profile = mkdtempSync(path.join(os.tmpdir(), 'marola-meet-chrome-'))
  const log = path.join(data, 'app.log')
  const problems = []
  try {
    execFileSync('open', [
      '-na', 'Google Chrome', '--args', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check',
      `--remote-debugging-port=${CHROME_PORT}`, '--new-window', MOCK
    ])
    const meet = await connect(CHROME_PORT, (t) => t.url.includes(MOCK_PAGE))
    openDevApp({ data, port: APP_PORT, log, env: { [TEAMS ? 'MAROLA_TEAMS_URL' : 'MAROLA_MEET_URL']: MOCK_PAGE } })
    const page = await connect(APP_PORT, (t) => !t.url.includes('#'))
    await page.waitFor("!!document.querySelector('#new-meeting')", 20_000)
    if (!(await page.evaluate('window.marola.getMeetAccess()'))) {
      await page.evaluate('window.marola.requestMeetAccess()')
      throw new Error(
        'Marola (.dev/Marola.app) does not have the Accessibility permission yet. Turn it on in System Settings > Privacy & ' +
          'Security > Accessibility (macOS has just shown the request) and run this again.'
      )
    }
    await page.evaluate("document.querySelector('#new-meeting').click()")
    await page.waitFor("!!document.querySelector('#meeting-toggle')", 5_000)
    await page.evaluate("document.querySelector('#meeting-toggle').click()")
    await page.waitFor("document.querySelector('#meeting-status')?.textContent.startsWith('Recording')", 25_000)
    const t0 = Date.now()
    const filled = await page
      .waitFor("document.querySelector('#meeting-participants')?.value.includes('Bruno Lima')", 15_000)
      .then(() => Date.now() - t0, () => null)
    const participants = await page.evaluate("document.querySelector('#meeting-participants').value")
    const title = await page.evaluate("document.querySelector('#meeting-title').value")
    console.log(filled === null ? 'the participants were not filled in' : `participants in ${filled} ms: ${participants}`)
    console.log(`title: ${title}`)
    if (participants !== 'Ana Souza, Bruno Lima') problems.push(`participants while recording: "${participants}"`)
    if (title !== TITLE) problems.push(`title while recording: "${title}"`)

    for (const [who, voice, text] of LINES) {
      await meet.evaluate(`speak('${who}')`)
      await say(voice, text)
      await meet.evaluate('speak(null)')
      await sleep(800)
    }
    await sleep(2000)
    await page.evaluate("document.querySelector('#meeting-toggle').click()")
    await page.waitFor("!!document.querySelector('#meeting-view')", 30_000)
    // Diarization runs after stopping; the names from Meet come with it.
    const [{ id }] = await page.evaluate('window.marola.listMeetings()')
    await page
      .waitFor(`window.marola.getMeeting(${id}).then((m) => Object.keys(m.speakerNames).length > 0)`, 90_000)
      .catch(() => undefined)
    const saved = await page.evaluate(`window.marola.getMeeting(${id})`)
    for (const s of saved.segments) {
      const who = s.channel === 'mic' ? 'You' : saved.speakerNames[s.speaker] ?? (s.speaker ? `Participant ${s.speaker}` : 'Participants')
      console.log(`  [${s.channel}] ${s.startSec.toFixed(1)} s ${who}: ${s.text}`)
    }
    console.log(`  names: ${JSON.stringify(saved.speakerNames)}; participants: ${saved.participants}`)
    // Each phrase of the system audio has to come out with the name of whoever spoke.
    for (const [who, , text, word] of LINES) {
      const segment = saved.segments.find((s) => s.channel === 'system' && s.text.toLowerCase().includes(word))
      const name = segment && saved.speakerNames[segment.speaker]
      if (!segment) problems.push(`the phrase "${text.slice(0, 30)}…" did not show up in the system audio`)
      else if (name !== NAMES[who]) problems.push(`"${text.slice(0, 30)}…" went to ${name ?? 'nobody'}, expected ${NAMES[who]}`)
    }
    page.close()
    meet.close()
  } finally {
    await quitDevApp(APP_PORT)
    try {
      execFileSync('pkill', ['-f', profile])
    } catch {
      // the test Chrome is already closed
    }
    await sleep(1500)
    for (const line of (existsSync(log) ? readFileSync(log, 'utf8') : '').split('\n')) {
      if (/\[marola\].*(Meet|meet|Teams)|marola-meet/.test(line)) console.log(line)
    }
    rmSync(data, { recursive: true, force: true })
    rmSync(profile, { recursive: true, force: true })
  }
  if (problems.length > 0) {
    console.error(`FAILED: ${problems.join('; ')}`)
    process.exitCode = 1
  } else {
    const source = TEAMS ? 'the participants came from the Teams tiles (the title stayed empty)' : 'the participants and the title came from the tiles'
    console.log(`OK: ${source}, and each voice got the name of whoever was speaking`)
  }
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
