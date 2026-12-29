import { Menu, nativeImage, Tray } from 'electron'
import trayIcon from '../../resources/trayTemplate.png?asset'
import trayIcon2x from '../../resources/trayTemplate@2x.png?asset'
import { trayMenu, type TrayActions, type TrayState } from './tray-menu'

export type { TrayActions, TrayState }

// Marola icon in the macOS menu bar, near the clock: opens the app, starts and stops the meeting, copies the
// last dictation and quits for good. While recording, a dot shows next to the icon.
export class MarolaTray {
  private readonly tray: Tray
  private state: TrayState = { recording: false, eventTitle: null, hasDictation: false }

  constructor(private readonly actions: TrayActions) {
    const image = nativeImage.createEmpty()
    image.addRepresentation({ scaleFactor: 1, buffer: nativeImage.createFromPath(trayIcon).toPNG() })
    image.addRepresentation({ scaleFactor: 2, buffer: nativeImage.createFromPath(trayIcon2x).toPNG() })
    // "Template" image: macOS paints it to match a light or dark menu bar.
    image.setTemplateImage(true)
    this.tray = new Tray(image)
    this.tray.setToolTip('Marola')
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
    this.tray.setTitle(this.state.recording ? '●' : '')
    this.tray.setContextMenu(Menu.buildFromTemplate(trayMenu(this.state, this.actions)))
  }
}
