import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { existsSync } from 'node:fs'
import readline from 'node:readline'
import type { MeetSnapshot } from '../../shared/meet'
import { desktopHelper } from './helpers'

export interface MeetWatchCallbacks {
  // `at` is the Date.now() of the reading.
  onSnapshot(snapshot: MeetSnapshot, at: number): void
  // The call tab is no longer in front, or was closed.
  onGone(at: number): void
  // The call's microphone button changed: true when muted, false when open, null without the button on the
  // page (outside the call) or with a label marola-meet-speakers does not know (`label` says which).
  onMicMuted(muted: boolean | null, label: string | null, at: number): void
  onError(message: string): void
}

// Meet or Teams tiles during the recording (marola-meet-speakers): who is in the call and who is speaking.
// `dumpFile` receives the page tree when Meet shows up without tiles (its HTML classes changed).
export class MeetWatcher {
  private stopping = false

  private constructor(private readonly child: ChildProcessWithoutNullStreams) {}

  static start(callbacks: MeetWatchCallbacks, dumpFile: string): MeetWatcher | null {
    const helper = desktopHelper('marola-meet-speakers')
    if (!existsSync(helper)) return null
    const args = ['--dump', dumpFile]
    // For the tests with a page that imitates Meet or Teams, and to change the HTML classes without
    // recompiling when Meet changes.
    if (process.env.MAROLA_MEET_URL) args.push('--url', process.env.MAROLA_MEET_URL)
    if (process.env.MAROLA_TEAMS_URL) args.push('--teams-url', process.env.MAROLA_TEAMS_URL)
    if (process.env.MAROLA_MEET_SELECTORS) args.push('--selectors', process.env.MAROLA_MEET_SELECTORS)
    const watcher = new MeetWatcher(spawn(helper, args))
    readline.createInterface({ input: watcher.child.stdout }).on('line', (line) => {
      let event: Record<string, unknown>
      try {
        event = JSON.parse(line)
      } catch {
        return
      }
      const at = typeof event.at === 'number' ? event.at : Date.now()
      if (event.event === 'meet') {
        const participants = Array.isArray(event.participants) ? event.participants : []
        callbacks.onSnapshot(
          {
            title: typeof event.title === 'string' && event.title ? event.title : null,
            url: typeof event.url === 'string' && event.url ? event.url : null,
            participants: participants
              .filter((p): p is { name: string; speaking?: unknown } => typeof p?.name === 'string' && p.name !== '')
              .map((p) => ({ name: p.name, speaking: p.speaking === true }))
          },
          at
        )
      } else if (event.event === 'mic') {
        const muted = typeof event.muted === 'boolean' ? event.muted : null
        callbacks.onMicMuted(muted, typeof event.label === 'string' ? event.label : null, at)
      } else if (event.event === 'meet-gone') {
        callbacks.onGone(at)
      } else if (event.event === 'permission-denied') {
        callbacks.onError('no Accessibility permission')
      } else if (event.event === 'dump') {
        console.log(`[marola] Meet with no recognized tiles; the page tree was written to ${String(event.file)}`)
      }
    })
    watcher.child.stderr.on('data', () => undefined)
    watcher.child.on('error', (error) => callbacks.onError(error.message))
    watcher.child.on('exit', (code) => {
      if (!watcher.stopping && code !== 0 && code !== 2) callbacks.onError(`marola-meet-speakers exited (code ${code})`)
    })
    // If the app dies, stdin closes and the executable ends by itself.
    watcher.child.stdin.on('error', () => undefined)
    return watcher
  }

  stop(): void {
    this.stopping = true
    this.child.kill('SIGTERM')
  }
}
