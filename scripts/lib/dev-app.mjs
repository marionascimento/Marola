// Opens and quits .dev/Marola.app for the checks with the real microphone and system audio
// (scripts/check-*.mjs), always with a temporary database. The instance of the test is recognized by
// its debugging port: an instance already open for daily use, with the same bundle id, is never touched.
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { prepareDataDir, ROOT } from './data-dir.mjs'
import { sleep } from './devtools.mjs'

export const APP = path.join(ROOT, '.dev', 'Marola.app')

const pids = (pattern) => {
  try {
    return execFileSync('pgrep', ['-f', pattern], { encoding: 'utf8' }).trim().split('\n').filter(Boolean).map(Number)
  } catch {
    // pgrep exits with 1 when nothing matches
    return []
  }
}
const testPids = (port) => pids(`Marola\\.app/Contents/MacOS/Marola .*--remote-debugging-port=${port}`)

// The phrases of the test would end up in a recording in progress, and the test switches audio devices.
export function assertNotRecording() {
  if (pids('marola-audio-tap').length > 0) throw new Error('Marola is recording a meeting; run this again after it')
}

// `log` gets what the app prints; `env` adds to the environment.
export function openDevApp({ data, port, log, env = {} }) {
  prepareDataDir(data)
  const all = { MAROLA_DATA_DIR: data, MAROLA_LAUNCH_AGENTS: path.join(data, 'launch-agents'), ...env }
  const envArgs = Object.entries(all).flatMap(([name, value]) => ['--env', `${name}=${value}`])
  execFileSync('open', ['-n', '--stdout', log, '--stderr', log, ...envArgs, APP, '--args', ROOT, `--remote-debugging-port=${port}`])
}

// Quits the instance of the test the normal way (SIGTERM) and waits for it to be gone.
export async function quitDevApp(port) {
  const kill = (signal) => {
    for (const pid of testPids(port)) {
      try {
        process.kill(pid, signal)
      } catch {
        // already closed
      }
    }
  }
  kill('SIGTERM')
  for (let waited = 0; waited < 5_000 && testPids(port).length > 0; waited += 250) await sleep(250)
  kill('SIGKILL')
}
