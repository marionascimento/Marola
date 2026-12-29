// What the end-to-end tests (scripts/e2e-*.mjs) share: the audio clips of the fake microphone and of the
// fake system audio, and the app opened with every fake helper of scripts/fake-* and a temporary database.
import { spawn, spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import electronPath from 'electron'
import { prepareDataDir, ROOT } from './data-dir.mjs'
import { sleep } from './devtools.mjs'

const SAMPLE = path.join(ROOT, 'samples', 'meeting-ptbr.wav')
const script = (name) => path.join(ROOT, 'scripts', name)

// Cuts the part of samples/meeting-ptbr.wav each channel plays: { mic: [fromSec, durationSec], system: ... }.
export function cutClips(tmp, ranges) {
  if (!existsSync(SAMPLE)) throw new Error('Run this first: npm run sample:ptbr')
  const clips = {}
  for (const [channel, [fromSec, durationSec]] of Object.entries(ranges)) {
    clips[channel] = path.join(tmp, `${channel}.wav`)
    const args = ['-nostdin', '-loglevel', 'error', '-ss', String(fromSec), '-t', String(durationSec), '-i', SAMPLE]
    const ffmpeg = spawnSync('ffmpeg', [...args, '-c:a', 'pcm_s16le', clips[channel]])
    if (ffmpeg.status !== 0) throw new Error(`ffmpeg failed: ${ffmpeg.stderr}`)
  }
  return clips
}

const executableOf = (app) => (process.platform === 'win32' ? path.join(app, 'Marola.exe') : path.join(app, 'Contents', 'MacOS', 'Marola'))

// Opens the app from this folder, or the packaged one, with the data in <tmp>/data. `env` adds to the
// environment (the files that drive each fake).
export function launchApp({ tmp, clips, port, env = {}, electronArgs = [], packagedApp = null }) {
  const data = prepareDataDir(path.join(tmp, 'data'))
  return spawn(
    packagedApp ? executableOf(packagedApp) : electronPath,
    [
      ...electronArgs,
      ...(packagedApp ? [] : [ROOT]),
      `--remote-debugging-port=${port}`,
      '--use-fake-device-for-media-stream',
      `--use-file-for-fake-audio-capture=${clips.mic}%noloop`,
      '--use-fake-ui-for-media-stream',
      // The isolated audio service cannot read the WAV of the fake microphone. Running it in the main
      // process solves that without turning off the sandbox of the page.
      '--disable-features=AudioServiceOutOfProcess'
    ],
    {
      stdio: ['ignore', 'inherit', 'inherit'],
      env: {
        ...process.env,
        MAROLA_AUDIO_TAP: script('fake-audio-tap.sh'),
        MAROLA_FAKE_SYSTEM_AUDIO: clips.system,
        MAROLA_CLAUDE_PATH: script(process.platform === 'win32' ? 'fake-claude.cmd' : 'fake-claude.mjs'),
        MAROLA_DIARIZER: script('fake-diarizer.sh'),
        MAROLA_CALENDAR: script('fake-calendar.sh'),
        MAROLA_CALL_WATCH: script('fake-call-watch.sh'),
        MAROLA_MEET_SPEAKERS: script('fake-meet-speakers.sh'),
        MAROLA_DICTATION: script('fake-dictation.mjs'),
        CLAUDE_CONFIG_DIR: path.join(tmp, 'claude-config'),
        MAROLA_DATA_DIR: data,
        // The login item of the test does not touch the real one (~/Library/LaunchAgents).
        MAROLA_LAUNCH_AGENTS: path.join(tmp, 'launch-agents'),
        // The packaged app would look in ~/Library/Application Support/Marola/models.
        MAROLA_MODELS_DIR: path.join(ROOT, 'models'),
        ...env
      }
    }
  )
}

export async function stopApp(app) {
  // On Windows, a kill ends only the main process.
  if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(app.pid), '/T', '/F'])
  else app.kill('SIGTERM')
  await sleep(1_500)
  if (app.exitCode === null && app.signalCode === null) app.kill('SIGKILL')
}

// Checks printed as they happen; `finish` sets the exit code.
export function reporter() {
  const problems = []
  return {
    check(ok, message) {
      if (!ok) problems.push(message)
      console.log(`${ok ? 'ok    ' : 'FAILED'} ${message}`)
    },
    fail(error) {
      problems.push(String(error))
      console.error(error)
    },
    finish(name) {
      if (problems.length > 0) {
        console.error(`FAILED: ${problems.length} problem(s)`)
        process.exitCode = 1
      } else {
        console.log(`OK: ${name}`)
      }
    }
  }
}

// true when the promise resolves, false when it rejects.
export const passes = (promise) => promise.then(() => true, () => false)
