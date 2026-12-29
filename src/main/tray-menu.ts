import type { MenuItemConstructorOptions } from 'electron'
import { t } from '../shared/i18n'

export interface TrayActions {
  open(): void
  startMeeting(): void
  stopMeeting(): void
  // Copies the text of the last dictation (when it did not reach the app, for instance).
  copyLastDictation(): void
  quit(): void
}

export interface TrayState {
  recording: boolean
  // Calendar event happening now, for the "Start meeting" item.
  eventTitle: string | null
  // There is a dictation in the history to copy.
  hasDictation: boolean
}

// Items of the menu bar icon menu, separate from Tray so the test can build them without Electron.
export function trayMenu(state: TrayState, actions: TrayActions): MenuItemConstructorOptions[] {
  const meetingItem: MenuItemConstructorOptions = state.recording
    ? { label: t('Stop meeting'), click: () => actions.stopMeeting() }
    : {
        label: state.eventTitle ? t('Record: {title}', { title: state.eventTitle }) : t('Start meeting'),
        click: () => actions.startMeeting()
      }
  return [
    { label: state.recording ? t('Recording') : 'Marola', enabled: false },
    { type: 'separator' },
    { label: t('Open Marola'), click: () => actions.open() },
    meetingItem,
    // Without opening the app.
    { label: t('Copy last dictation'), enabled: state.hasDictation, click: () => actions.copyLastDictation() },
    { type: 'separator' },
    { label: t('Quit Marola'), click: () => actions.quit() }
  ]
}
