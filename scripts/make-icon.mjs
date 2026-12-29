// Generates Marola's icons from the SVGs in build/:
// - build/icon.svg: build/icon.icns (packaged app and .dev/Marola.app) and resources/icon.png (Dock icon
//   in npm run dev);
// - build/tray.svg: resources/trayTemplate.png and @2x (menu bar, "template" image).
// Electron's Chromium draws the SVG on a transparent background, each size straight from the vector
// (qlmanage would paint the background white).
// Usage: npm run icon
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { app, BrowserWindow } from 'electron'

const ROOT = path.resolve(import.meta.dirname, '..')
// macOS iconset names: each size in 1x and 2x.
const SIZES = [16, 32, 128, 256, 512]
// The menu bar uses 18 points.
const TRAY_SIZE = 18

app.dock?.hide()
app.whenReady().then(async () => {
  const tmp = mkdtempSync(path.join(os.tmpdir(), 'marola-icon-'))
  const iconset = path.join(tmp, 'icon.iconset')
  try {
    const win = new BrowserWindow({ show: false, width: 1024, height: 1024, transparent: true, frame: false })
    const debug = win.webContents.debugger

    // Draws the SVG in the window. The debugger is only attached after the first page (before that, its
    // commands wait forever).
    async function show(file) {
      const svg = readFileSync(path.join(ROOT, 'build', file))
      const html = `<body style="margin:0;background:transparent"><img src="data:image/svg+xml;base64,${svg.toString('base64')}" style="display:block;width:100vw;height:100vh"></body>`
      await win.loadURL(`data:text/html;base64,${Buffer.from(html).toString('base64')}`)
      if (!debug.isAttached()) debug.attach()
      await debug.sendCommand('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } })
    }

    async function render(size) {
      await debug.sendCommand('Emulation.setDeviceMetricsOverride', { width: size, height: size, deviceScaleFactor: 1, mobile: false })
      const { data } = await debug.sendCommand('Page.captureScreenshot', { format: 'png' })
      return Buffer.from(data, 'base64')
    }

    await show('icon.svg')
    mkdirSync(iconset)
    for (const size of SIZES) {
      writeFileSync(path.join(iconset, `icon_${size}x${size}.png`), await render(size))
      writeFileSync(path.join(iconset, `icon_${size}x${size}@2x.png`), await render(size * 2))
    }
    execFileSync('iconutil', ['-c', 'icns', iconset, '-o', path.join(ROOT, 'build', 'icon.icns')])
    writeFileSync(path.join(ROOT, 'resources', 'icon.png'), await render(512))

    await show('tray.svg')
    writeFileSync(path.join(ROOT, 'resources', 'trayTemplate.png'), await render(TRAY_SIZE))
    writeFileSync(path.join(ROOT, 'resources', 'trayTemplate@2x.png'), await render(TRAY_SIZE * 2))
    console.log('build/icon.icns, resources/icon.png and resources/trayTemplate*.png generated')
  } finally {
    rmSync(tmp, { recursive: true, force: true })
    app.quit()
  }
})
