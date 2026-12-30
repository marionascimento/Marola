import { app, systemPreferences } from 'electron'
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { t } from '../../../shared/i18n'
import { isPackaged } from '../../packaged'
import type { HelperName, Platform } from '../types'
import { LaunchAgent } from './login-item'
import { SystemAudioCapture } from './system-audio'

// Swift executables: the package in native/ each one comes from and, for the tests, the environment variable
// that replaces it with a fake script.
const HELPERS: Record<HelperName | 'marola-audio-tap', { source: string; env?: string }> = {
  'marola-audio-tap': { source: 'audio-tap', env: 'MAROLA_AUDIO_TAP' },
  'marola-calendar': { source: 'desktop', env: 'MAROLA_CALENDAR' },
  'marola-call-watch': { source: 'desktop', env: 'MAROLA_CALL_WATCH' },
  'marola-diarizer': { source: 'speech', env: 'MAROLA_DIARIZER' },
  'marola-dictation': { source: 'desktop', env: 'MAROLA_DICTATION' },
  'marola-meet-speakers': { source: 'desktop', env: 'MAROLA_MEET_SPEAKERS' },
  'marola-transcriber': { source: 'speech' }
}

// In the packaged app they go in Resources.
function helperPath(name: keyof typeof HELPERS): string {
  const { source, env } = HELPERS[name]
  const fromEnv = env && process.env[env]
  if (fromEnv) return fromEnv
  return isPackaged
    ? path.join(process.resourcesPath, name)
    : path.join(app.getAppPath(), 'native', source, '.build', 'release', name)
}

export const mac: Platform = {
  id: 'mac',

  helper: (name) => {
    const file = helperPath(name)
    return existsSync(file) ? file : null
  },

  startSystemAudio: (callbacks) => SystemAudioCapture.start(helperPath('marola-audio-tap'), callbacks),

  ensureMicrophoneAccess: async () => {
    const status = systemPreferences.getMediaAccessStatus('microphone')
    const granted =
      status === 'not-determined' ? await systemPreferences.askForMediaAccess('microphone') : status === 'granted'
    if (!granted) {
      throw new Error(t('No permission to use the microphone. Allow it in System Settings > Privacy & Security > Microphone.'))
    }
  },

  accessibility: (ask) => systemPreferences.isTrustedAccessibilityClient(ask),

  userFullName: () =>
    new Promise((resolve) => {
      execFile('id', ['-F'], { timeout: 2_000 }, (error, stdout) => {
        resolve((error ? '' : stdout.trim()) || os.userInfo().username)
      })
    }),

  // MAROLA_LAUNCH_AGENTS: another folder for the tests, instead of ~/Library/LaunchAgents.
  loginItem: (command) =>
    new LaunchAgent(process.env.MAROLA_LAUNCH_AGENTS ?? path.join(os.homedir(), 'Library', 'LaunchAgents'), command),

  // No title bar: the window buttons sit over the top of the sidebar, and the bar of each screen drags the
  // window.
  windowChrome: { titleBarStyle: 'hidden', trafficLightPosition: { x: 18, y: 20 } }
}
