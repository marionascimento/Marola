import { app, BrowserWindow, screen } from 'electron'
import { t } from '../shared/i18n'
import type { CallAlert, MicApp } from '../shared/types'

// Alert window: the card (src/renderer/src/components/CallAlertPopup.tsx) plus the transparent margin of its
// shadow.
const WIDTH = 424
const HEIGHT = 100
const SCREEN_MARGIN = 6

// Call alert outside the Marola window: a small frameless window in the top right corner of the screen where
// the mouse is. It is a macOS panel (`type: 'panel'`): it stays above other apps, full screen ones included,
// shows on every desktop and does not take the focus from the call. It works with the app window closed (the
// app stays in the menu bar). Created when the app opens (prepare) and reused for every alert.
export class CallPopup {
  private window: BrowserWindow | null = null
  private alert: CallAlert | null = null
  private shown = 0

  constructor(
    private readonly preload: string,
    // Loads the interface at the alert address (#call-alert).
    private readonly load: (window: BrowserWindow, hash: string) => void
  ) {}

  current(): CallAlert | null {
    return this.alert
  }

  // Opens the window hidden, with the page already loaded, so the first alert appears ready instead of still
  // loading.
  prepare(): void {
    this.ensureWindow()
  }

  show(alert: CallAlert): void {
    // The calendar event started while the alert of an app using the microphone is on the screen: same alert,
    // now with the event, and still tied to the microphone (the event alone would disappear after 20 s).
    const current = this.alert
    if (alert.event && !alert.appId && !alert.kind && current?.appId && !current.kind) {
      alert = { ...alert, app: current.app, appId: current.appId }
    }
    alert = { ...alert, id: ++this.shown }
    this.alert = alert
    const window = this.ensureWindow()
    const { workArea } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
    window.setBounds({
      x: workArea.x + workArea.width - WIDTH - SCREEN_MARGIN,
      y: workArea.y + SCREEN_MARGIN,
      width: WIDTH,
      height: HEIGHT
    })
    // While loading, the page asks for the alert when it opens (getCallAlert); once open, it receives it
    // here.
    if (!window.webContents.isLoading()) window.webContents.send('marola:call-alert', alert)
    window.showInactive()
    // The alert can exist and not be visible (app hidden, panel gone): the log says how it ended up.
    this.logState('when shown')
    setTimeout(() => {
      if (this.alert?.id === alert.id) this.logState('2 s later')
    }, 2_000)
  }

  // The alert of an app using the microphone does not disappear by itself: Teams in Chrome opens the
  // microphone on the join screen already, and the user may take minutes to join. It goes away with the
  // answer or when the app releases the microphone (gave up on the call, or it ended).
  micApps(apps: readonly MicApp[]): void {
    const alert = this.alert
    if (!alert || alert.kind || !alert.appId || apps.some((app) => app.bundleId === alert.appId)) return
    console.log(`[marola] ${alert.app ?? 'the app'} released the microphone: hiding the call alert`)
    this.hide()
  }

  // The screen forgets the alert too: while hidden, its countdown must not answer for the next one.
  hide(): void {
    this.alert = null
    if (this.window && !this.window.isDestroyed()) {
      if (!this.window.webContents.isLoading()) this.window.webContents.send('marola:call-alert', null)
      this.window.hide()
    }
  }

  private logState(when: string): void {
    const window = this.window
    if (!window || window.isDestroyed()) return
    console.log(
      `[marola] alert window ${when}: ${window.isVisible() ? 'visible' : 'not visible'}, ` +
        `page ${window.webContents.isLoading() ? 'loading' : 'ready'}, ` +
        `app ${app.isHidden() ? 'hidden' : 'not hidden'}, ${app.dock?.isVisible() ? 'in the Dock' : 'not in the Dock'}`
    )
  }

  private ensureWindow(): BrowserWindow {
    if (this.window && !this.window.isDestroyed()) return this.window
    const window = new BrowserWindow({
      width: WIDTH,
      height: HEIGHT,
      show: false,
      title: t('Marola call alert'),
      type: 'panel',
      frame: false,
      transparent: true,
      hasShadow: false,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      // Clicking does not activate Marola: the first click already presses the button.
      focusable: false,
      acceptFirstMouse: true,
      webPreferences: {
        preload: this.preload,
        contextIsolation: true,
        sandbox: true,
        // Hidden almost all the time, the page would be throttled by Chromium and macOS (background process):
        // when the alert appears, the page has to draw it right away, like the dictation pill.
        backgroundThrottling: false
      }
    })
    window.setAlwaysOnTop(true, 'floating')
    window.on('closed', () => {
      if (this.window === window) this.window = null
    })
    // Without the page, the transparent window would show up empty: the next alert creates another.
    window.webContents.on('render-process-gone', (_event, details) => {
      console.warn(`[marola] the call alert page crashed (${details.reason}): it will be created again`)
      if (this.window === window) this.window = null
      window.destroy()
    })
    this.load(window, 'call-alert')
    this.window = window
    return window
  }
}
