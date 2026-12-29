import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { existsSync } from 'node:fs'
import readline from 'node:readline'
import { isCallApp } from '../../shared/calls'
import type { MicApp } from '../../shared/types'
import { desktopHelper } from './helpers'

// Marola's own bundle ids: the packaged app, the development version (scripts/dev-app.sh) and the plain
// Electron of npm run dev.
const OWN_BUNDLES = ['local.marola', 'com.github.Electron']

// Follows which apps use the microphone (marola-call-watch) and reports changes, leaving out Marola itself
// and what is not a call (dictation, Siri).
export class CallWatcher {
  private constructor(private readonly child: ChildProcessWithoutNullStreams) {}

  static start(onChange: (apps: MicApp[]) => void, onError: (message: string) => void): CallWatcher | null {
    const helper = desktopHelper('marola-call-watch')
    if (!existsSync(helper)) return null
    const child = spawn(helper, OWN_BUNDLES.flatMap((prefix) => ['--ignore', prefix]))
    readline.createInterface({ input: child.stdout }).on('line', (line) => {
      try {
        const { apps } = JSON.parse(line) as { apps: MicApp[] }
        onChange(apps.filter(isCallApp))
      } catch {
        // incomplete or unexpected line: wait for the next one
      }
    })
    child.stderr.on('data', () => undefined)
    child.on('error', (error) => onError(error.message))
    child.on('exit', (code, signal) => {
      if (signal !== 'SIGTERM' && code !== 0) onError(`marola-call-watch exited (code ${code})`)
    })
    // If the app dies, stdin closes and the executable ends by itself.
    child.stdin.on('error', () => undefined)
    return new CallWatcher(child)
  }

  stop(): void {
    this.child.kill('SIGTERM')
  }
}
