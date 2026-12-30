import type { BrowserWindow } from 'electron'
import path from 'node:path'

export const PRELOAD = path.join(__dirname, '../preload/index.js')

// The interface (renderer); with `hash`, another screen of the same bundle, like the call alert.
export function loadInterface(window: BrowserWindow, hash = ''): void {
  if (process.env.ELECTRON_RENDERER_URL) {
    void window.loadURL(process.env.ELECTRON_RENDERER_URL + (hash ? `#${hash}` : ''))
  } else {
    void window.loadFile(path.join(__dirname, '../renderer/index.html'), { hash })
  }
}
