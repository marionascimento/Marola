// Windows of a process as macOS shows them (CGWindowListCopyWindowInfo, through the JavaScript of
// osascript): whether they are on screen, the layer and the size. The page of a window can say it is
// visible without the window being on screen (hidden app, another desktop), and the other way around.
// Usage: const list = await windowsOf(pid); list.filter((w) => w.onScreen && w.width === 424)
import { execFile } from 'node:child_process'

const SCRIPT = `
ObjC.import('CoreGraphics')
function run(argv) {
  const pid = Number(argv[0])
  const list = ObjC.castRefToObject($.CGWindowListCopyWindowInfo($.kCGWindowListOptionAll, 0)).js
  return JSON.stringify(
    list
      .map((w) => w.js)
      .filter((w) => w.kCGWindowOwnerPID.js === pid)
      .map((w) => {
        const b = w.kCGWindowBounds.js
        return {
          onScreen: !!w.kCGWindowIsOnscreen?.js,
          layer: w.kCGWindowLayer.js,
          alpha: w.kCGWindowAlpha.js,
          x: b.X.js,
          y: b.Y.js,
          width: b.Width.js,
          height: b.Height.js
        }
      })
  )
}`

export function windowsOf(pid) {
  return new Promise((resolve, reject) => {
    execFile('osascript', ['-l', 'JavaScript', '-e', SCRIPT, String(pid)], { timeout: 10_000 }, (error, stdout) => {
      if (error) reject(error)
      else resolve(JSON.parse(stdout))
    })
  })
}
