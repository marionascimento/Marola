import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'

// Opened by the login item: the app starts only in the menu bar icon, without the window.
export const HIDDEN_FLAG = '--hidden'
const LABEL = 'local.marola'

// Opens Marola at login: a LaunchAgent in ~/Library/LaunchAgents, which macOS runs with HIDDEN_FLAG when the
// user logs in. Electron's login item (app.setLoginItemSettings) does not pass arguments on macOS, and the
// development app (.dev/Marola.app, from npm run start:mac) needs the project path to open Marola instead of
// an empty Electron. `command` is the app executable plus whatever else it needs.
export class LoginItem {
  private readonly file: string

  constructor(
    dir: string,
    private readonly command: readonly string[]
  ) {
    this.file = path.join(dir, `${LABEL}.plist`)
  }

  enabled(): boolean {
    return existsSync(this.file)
  }

  set(enabled: boolean): void {
    if (!enabled) {
      rmSync(this.file, { force: true })
      return
    }
    mkdirSync(path.dirname(this.file), { recursive: true })
    writeFileSync(this.file, this.plist())
  }

  // On startup: an enabled item that opens this executable, or one that no longer exists (the app moved or
  // was renamed), starts opening this app with the current command. An item that still opens another Marola
  // is left alone, so npm run dev and the tests do not take the place of the installed app.
  refresh(): void {
    if (!this.enabled()) return
    const current = readFileSync(this.file, 'utf8')
    const match = /<key>ProgramArguments<\/key>\s*<array>\s*<string>([^<]*)<\/string>/.exec(current)
    const program = match && unxml(match[1])
    if (program && program !== this.command[0] && existsSync(program)) return
    if (current !== this.plist()) this.set(true)
  }

  private plist(): string {
    return loginPlist([...this.command, HIDDEN_FLAG])
  }
}

const xml = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const unxml = (text: string): string => text.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')

// Interactive: without the CPU and disk limits launchd puts on background processes (transcription runs in
// the app). Aqua: only in a graphical session, not in an SSH login.
export function loginPlist(args: readonly string[]): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array>
${args.map((arg) => `    <string>${xml(arg)}</string>`).join('\n')}
  </array>
  <key>RunAtLoad</key>
  <true/>
  <key>ProcessType</key>
  <string>Interactive</string>
  <key>LimitLoadToSessionType</key>
  <string>Aqua</string>
</dict>
</plist>
`
}
