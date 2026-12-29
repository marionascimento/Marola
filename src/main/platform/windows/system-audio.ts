import { BrowserWindow, desktopCapturer, session } from 'electron'
import { t } from '../../../shared/i18n'
import { loadInterface, PRELOAD } from '../../interface'
import type { SystemAudio, SystemAudioCallbacks } from '../types'

const RETRY_MS = 2_000

// What the computer plays, through the loopback capture of Chromium. Only a page can open it, so a hidden
// window does (src/renderer/src/audio/system-audio.ts), in a session of its own: no other page of the app can
// capture. The audio comes with a screen capture, which Chromium demands; the image is neither shown nor kept.
export class LoopbackCapture implements SystemAudio {
  private readonly window: BrowserWindow
  private retry: ReturnType<typeof setTimeout> | null = null
  private opened = false
  private stopped = false

  static start(callbacks: SystemAudioCallbacks): SystemAudio {
    return new LoopbackCapture(callbacks)
  }

  private constructor(private readonly callbacks: SystemAudioCallbacks) {
    const own = session.fromPartition('system-audio')
    own.setDisplayMediaRequestHandler(async (_request, respond) => {
      try {
        const [screen] = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } })
        respond({ video: screen, audio: 'loopback' })
      } catch {
        // An empty answer refuses the request, and the page gets the error.
        respond({})
      }
    })
    this.window = new BrowserWindow({
      show: false,
      webPreferences: { preload: PRELOAD, contextIsolation: true, sandbox: true, backgroundThrottling: false, session: own }
    })
    const { webContents } = this.window
    webContents.ipc.on('marola:system-audio', (_event, samples: unknown) => {
      if (!this.stopped && samples instanceof Float32Array) this.callbacks.onBlock(samples)
    })
    // The output device changed or the capture ended: open it again on the current device.
    webContents.ipc.on('marola:system-audio-ended', (_event, reason: unknown) => {
      if (this.stopped) return
      console.log(`[marola] system audio: ${String(reason)}; opening it again`)
      void this.open()
    })
    webContents.on('did-finish-load', () => void this.open())
    webContents.on('render-process-gone', (_event, details) => {
      if (this.stopped) return
      console.warn(`[marola] system audio: the capture page crashed (${details.reason}); loading it again`)
      this.retryIn(() => loadInterface(this.window, 'system-audio'))
    })
    loadInterface(this.window, 'system-audio')
  }

  stop(): void {
    this.stopped = true
    if (this.retry) clearTimeout(this.retry)
    if (!this.window.isDestroyed()) this.window.destroy()
  }

  private async open(): Promise<void> {
    let error: string | null
    try {
      // `true`: counts as a click of the person, which Chromium demands to capture the screen.
      error = (await this.window.webContents.executeJavaScript('window.openSystemAudio()', true)) as string | null
    } catch (failure) {
      error = failure instanceof Error ? failure.message : String(failure)
    }
    if (this.stopped) return
    if (error === null) {
      console.log(`[marola] system audio ${this.opened ? 'reopened' : 'open'}`)
      if (this.opened) this.callbacks.onGap()
      this.opened = true
      return
    }
    console.warn(`[marola] system audio did not open: ${error}`)
    // Reported once; a device that comes back later is still picked up.
    if (!this.opened) this.callbacks.onError(t('Could not capture the system audio: {error}.', { error }))
    this.opened = true
    this.retryIn(() => void this.open())
  }

  private retryIn(action: () => void): void {
    if (this.retry) clearTimeout(this.retry)
    this.retry = setTimeout(action, RETRY_MS)
  }
}
