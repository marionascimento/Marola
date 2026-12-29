import { BrowserWindow, screen } from 'electron'
import { t } from '../../shared/i18n'
import type { DictationPillState } from '../../shared/types'

// Pill window (src/renderer/src/components/DictationPill.tsx), with the transparent margin of its shadow.
const WIDTH = 440
const HEIGHT = 76
const BOTTOM_MARGIN = 12

// Dictation pill: at the bottom center of the screen where the mouse is, above everything (including full
// screen apps and on every desktop), without taking the focus from the field the text will go into, and out
// of screen sharing. It is also what opens the dictation microphone: it stays created (hidden) while
// dictation is on, so the microphone opens fast.
export class DictationPill {
  private window: BrowserWindow | null = null
  private state: DictationPillState = { phase: 'idle' }

  constructor(
    private readonly preload: string,
    // Loads the interface at the pill address (#dictation).
    private readonly load: (window: BrowserWindow, hash: string) => void
  ) {}

  // Opens the window hidden, so the page is already loaded at the first dictation.
  prepare(): void {
    this.ensureWindow()
  }

  show(state: DictationPillState): void {
    this.state = state
    const window = this.ensureWindow()
    if (!window.webContents.isLoading()) window.webContents.send('marola:dictation-pill', state)
    // "prepare" opens the microphone without showing anything; "idle" closes and hides.
    if (state.phase === 'prepare') return
    if (state.phase === 'idle') {
      window.hide()
      return
    }
    if (!window.isVisible()) {
      const { workArea } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
      window.setBounds({
        x: Math.round(workArea.x + (workArea.width - WIDTH) / 2),
        y: workArea.y + workArea.height - HEIGHT - BOTTOM_MARGIN,
        width: WIDTH,
        height: HEIGHT
      })
      window.showInactive()
    }
  }

  // Start or end sound, played by the page (the window is already open during the dictation).
  play(sound: 'start' | 'stop'): void {
    const window = this.window
    if (window && !window.isDestroyed() && !window.webContents.isLoading()) window.webContents.send('marola:dictation-sound', sound)
  }

  close(): void {
    this.window?.destroy()
    this.window = null
  }

  private ensureWindow(): BrowserWindow {
    if (this.window && !this.window.isDestroyed()) return this.window
    const window = new BrowserWindow({
      width: WIDTH,
      height: HEIGHT,
      show: false,
      title: t('Marola dictation'),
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
      focusable: false,
      webPreferences: {
        preload: this.preload,
        contextIsolation: true,
        sandbox: true,
        // While hidden, the page still has to open the microphone and send the audio without delay.
        backgroundThrottling: false
      }
    })
    window.setAlwaysOnTop(true, 'screen-saver')
    window.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
    // Left out of screen sharing (in a call, the others do not see the pill).
    window.setContentProtection(true)
    window.setIgnoreMouseEvents(true)
    // When it finishes loading, the page gets the current state (a dictation may already be starting).
    window.webContents.on('did-finish-load', () => window.webContents.send('marola:dictation-pill', this.state))
    window.on('closed', () => {
      if (this.window === window) this.window = null
    })
    this.load(window, 'dictation')
    this.window = window
    return window
  }
}
