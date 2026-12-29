import { app, systemPreferences } from 'electron'
import os from 'node:os'
import { t } from '../../../shared/i18n'
import { HIDDEN_FLAG } from '../hidden-flag'
import type { Platform } from '../types'
import { LoopbackCapture } from './system-audio'

export const windows: Platform = {
  id: 'windows',

  // The Swift helpers are for macOS only: calendar, call alerts, call names, dictation, diarization and
  // Parakeet Ultra stay off.
  helper: () => null,

  startSystemAudio: (callbacks) => LoopbackCapture.start(callbacks),

  // Windows has no request to show: desktop apps are allowed or denied together, in its settings.
  ensureMicrophoneAccess: async () => {
    if (systemPreferences.getMediaAccessStatus('microphone') === 'denied') {
      throw new Error(
        t('No permission to use the microphone. In Windows Settings > Privacy & security > Microphone, allow desktop apps to use it.')
      )
    }
  },

  accessibility: () => false,

  userFullName: async () => os.userInfo().username,

  // An entry in the Run key of the registry.
  loginItem: ([program, ...args]) => {
    const entry = { path: program, args: [...args.map((arg) => `"${arg}"`), HIDDEN_FLAG] }
    return {
      enabled: () => app.getLoginItemSettings(entry).openAtLogin,
      set: (enabled) => app.setLoginItemSettings({ ...entry, openAtLogin: enabled }),
      refresh: () => {}
    }
  },

  // The usual title bar; the menu, which only repeats shortcuts, shows with Alt.
  windowChrome: { autoHideMenuBar: true }
}
