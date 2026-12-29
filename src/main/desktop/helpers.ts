import { app } from 'electron'
import path from 'node:path'
import { isPackaged } from '../packaged'

// Executables from native/desktop. In the packaged app they go in Resources; in the tests, an environment
// variable replaces each one with a fake script.
const ENV = {
  'marola-calendar': 'MAROLA_CALENDAR',
  'marola-call-watch': 'MAROLA_CALL_WATCH',
  'marola-dictation': 'MAROLA_DICTATION',
  'marola-meet-speakers': 'MAROLA_MEET_SPEAKERS'
}

export function desktopHelper(name: keyof typeof ENV): string {
  const fromEnv = process.env[ENV[name]]
  if (fromEnv) return fromEnv
  return isPackaged
    ? path.join(process.resourcesPath, name)
    : path.join(app.getAppPath(), 'native', 'desktop', '.build', 'release', name)
}
