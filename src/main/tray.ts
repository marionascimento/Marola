import { Menu, nativeImage, Tray } from 'electron'
import appIcon from '../../resources/icon.png?asset'
import trayIcon from '../../resources/trayTemplate.png?asset'
import trayIcon2x from '../../resources/trayTemplate@2x.png?asset'
import { tc } from '../shared/i18n'
import { trayMenu, type TrayActions, type TrayState } from './tray-menu'

export type { TrayActions, TrayState }

// Marola icon near the clock (the menu bar of macOS, the notification area of Windows): opens the app, starts and stops the meeting, copies the
// last dictation and quits for good. While recording, macOS shows a dot next to the icon, and Windows says so in
// its tooltip.
export class MarolaTray {
  private readonly tray: Tray
  private state: TrayState = { recording: false, eventTitle: null, hasDictation: false }

  constructor(private readonly actions: TrayActions) {
    if (process.platform === 'win32') {
      this.tray = new Tray(nativeImage.createFromPath(appIcon).resize({ width: 32, height: 32 }))
      this.tray.on('click', () => this.actions.open())
      this.render()
      return
    }
    const image = nativeImage.createEmpty()
    image.addRepresentation({ scaleFactor: 1, buffer: nativeImage.createFromPath(trayIcon).toPNG() })
    image.addRepresentation({ scaleFactor: 2, buffer: nativeImage.createFromPath(trayIcon2x).toPNG() })
    // "Template" image: macOS paints it to match a light or dark menu bar.
    image.setTemplateImage(true)
    this.tray = new Tray(image)
    this.render()
  }

  update(state: Partial<TrayState>): void {
    this.state = { ...this.state, ...state }
    this.render()
  }

  destroy(): void {
    this.tray.destroy()
  }

  private render(): void {
    // Windows ignores the title.
    this.tray.setTitle(this.state.recording ? '●' : '')
    this.tray.setToolTip(this.state.recording ? `Marola: ${tc('noun', 'Recording')}` : 'Marola')
    this.tray.setContextMenu(Menu.buildFromTemplate(trayMenu(this.state, this.actions)))
  }
}
