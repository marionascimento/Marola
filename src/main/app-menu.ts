import type { MenuItemConstructorOptions } from 'electron'
import { t } from '../shared/i18n'

export interface AppMenuActions {
  closeWindow(): void
}

// App menu. On macOS, replacing Electron's default, which is the same but with "Quit" on Cmd+Q. With the menu bar
// icon, Cmd+Q only closes the window, like the red button: the app stays there, with the meeting recording,
// the call alert and dictation, and really quits from the icon's "Quit Marola". Without the icon, Cmd+Q quits
// the app. Separate from Menu so the test can build it without Electron.
//
// On Windows the menu only keeps the shortcuts (zoom, copy and paste) and shows with Alt.
export function appMenu(system: 'mac' | 'windows', trayIcon: boolean, actions: AppMenuActions): MenuItemConstructorOptions[] {
  if (system === 'windows') return [{ role: 'fileMenu' }, { role: 'editMenu' }, { role: 'viewMenu' }, { role: 'windowMenu' }]
  return [
    {
      role: 'appMenu',
      submenu: [
        { role: 'about' },
        { type: 'separator' },
        { role: 'services' },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        trayIcon
          ? { label: t('Close window'), accelerator: 'CommandOrControl+Q', click: () => actions.closeWindow() }
          : { role: 'quit' }
      ]
    },
    { role: 'fileMenu' },
    { role: 'editMenu' },
    { role: 'viewMenu' },
    { role: 'windowMenu' }
  ]
}
