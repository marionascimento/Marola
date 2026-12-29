import { appendFileSync, renameSync, statSync } from 'node:fs'
import { format } from 'node:util'

// Past this size, the file becomes .1 and starts over.
const MAX_BYTES = 2 * 1024 * 1024

// Keeps the main process messages in a file. Opened from Finder or with `open`, the app has no terminal, and
// this is the only way to find out later what happened in a call: the events of the system audio capturer,
// the level that arrived, who was using the microphone, the call tiles and the end of the call.
export function logToFile(file: string): void {
  for (const level of ['log', 'warn', 'error'] as const) {
    const original = console[level].bind(console)
    console[level] = (...args: unknown[]): void => {
      original(...args)
      try {
        if ((statSync(file, { throwIfNoEntry: false })?.size ?? 0) > MAX_BYTES) renameSync(file, `${file}.1`)
        const time = new Date().toLocaleString('sv-SE').replace(' ', 'T')
        appendFileSync(file, `${time} ${level === 'log' ? '' : `${level} `}${format(...args)}\n`)
      } catch {
        // without the file, the message still goes to the terminal
      }
    }
  }
}
