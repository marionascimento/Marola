import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { SystemAudioCapture } from '../src/main/platform/mac/system-audio'

// Fake capturer in Node, in place of marola-audio-tap. The first time (without the mark file), it sends
// two blocks and hangs, like a capturer whose headset ran out of battery; after that, it sends one
// block every 100 ms.
const FAKE_TAP = `
const fs = require('node:fs')
const mark = process.argv[1]
const first = !fs.existsSync(mark)
fs.writeFileSync(mark, '')
process.stderr.write(JSON.stringify({ event: 'started' }) + '\\n')
const block = Buffer.alloc(1600 * 4)
if (first) process.stdout.write(Buffer.concat([block, block]))
else setInterval(() => process.stdout.write(block), 100)
setInterval(() => {}, 1000)
`

const silent = { log: console.log, warn: console.warn }
function quiet(): () => void {
  console.log = () => undefined
  console.warn = () => undefined
  return () => Object.assign(console, silent)
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

// Waits for the condition, checking every 20 ms, instead of a fixed time (which would depend on the
// load of the machine). Only fails after a generous `timeoutMs`.
async function until(condition: () => boolean, message: () => string, timeoutMs = 15_000): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (!condition()) {
    if (Date.now() > deadline) assert.fail(`did not happen within ${timeoutMs} ms: ${message()}`)
    await sleep(20)
  }
}

test('a capturer that hangs: another one is opened and the audio comes back', async () => {
  const restore = quiet()
  const dir = mkdtempSync(path.join(os.tmpdir(), 'marola-tap-'))
  let blocks = 0
  // How many blocks had arrived at each gap reported.
  const gaps: number[] = []
  // The watchdog counts from the opening: 1.5 s gives the fake's node time to start on a slow machine.
  const capture = SystemAudioCapture.start(
    process.execPath,
    { onBlock: () => blocks++, onGap: () => gaps.push(blocks), onError: (message) => assert.fail(message) },
    { args: ['-e', FAKE_TAP, path.join(dir, 'opened')], stallMs: 1500 }
  )
  try {
    // Stalled after the two blocks: the watchdog opens another capturer, which keeps sending blocks.
    await until(() => blocks > 6, () => `${blocks} blocks arrived, gaps at ${JSON.stringify(gaps)}`)
    // A single gap, reported after the two blocks of the capturer that hung.
    assert.deepEqual(gaps, [2])
  } finally {
    capture.stop()
    restore()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('a changed output reports the gap; without permission, it stops and does not try again', async () => {
  const restore = quiet()
  const events: string[] = []
  const script = (lines: object[], code: number): string =>
    `${lines.map((line) => `process.stderr.write(${JSON.stringify(JSON.stringify(line) + '\n')})`).join(';')}; setTimeout(() => process.exit(${code}), 50)`
  try {
    const changed = SystemAudioCapture.start(
      process.execPath,
      { onBlock: () => undefined, onGap: () => events.push('gap'), onError: (message) => events.push(message) },
      { args: ['-e', script([{ event: 'started' }, { event: 'output-changed', reason: 'sample-rate' }], 0)] }
    )
    await until(() => events.length > 0, () => 'nothing reported')
    changed.stop()
    assert.deepEqual(events, ['gap'])

    events.length = 0
    const denied = SystemAudioCapture.start(
      process.execPath,
      { onBlock: () => undefined, onGap: () => events.push('gap'), onError: (message) => events.push(message) },
      { args: ['-e', script([{ event: 'permission-denied' }], 2)], stallMs: 200 }
    )
    // No watchdog and no new capturer: only the permission error. To see that nothing else comes, it
    // waits long enough for the watchdog (200 ms) to have opened another one three times.
    await until(() => events.length > 0, () => 'nothing reported')
    await sleep(600)
    denied.stop()
    assert.equal(events.length, 1)
    assert.match(events[0], /^macOS did not allow system audio\./)
  } finally {
    restore()
  }
})

test('a capturer that does not exit on SIGTERM gets SIGKILL on stop', { skip: process.platform !== 'darwin' && 'only on macOS' }, async () => {
  const restore = quiet()
  // Ignores SIGTERM, like a marola-audio-tap stuck in AudioDeviceStop.
  const stuck = `process.on('SIGTERM', () => {}); process.stderr.write(JSON.stringify({ event: 'started' }) + '\\n'); setInterval(() => {}, 1000)`
  const capture = SystemAudioCapture.start(
    process.execPath,
    { onBlock: () => undefined, onGap: () => undefined, onError: (message) => assert.fail(message) },
    { args: ['-e', stuck], killAfterMs: 300 }
  )
  // The process is created by start; its events only arrive after this point.
  const child = (capture as unknown as { child: import('node:child_process').ChildProcess }).child
  const exited = new Promise<NodeJS.Signals | null>((resolve) => child.once('exit', (_code, signal) => resolve(signal)))
  let started = false
  child.stderr!.on('data', (data: Buffer) => {
    if (String(data).includes('started')) started = true
  })
  try {
    // The fake writes "started" after it begins to ignore SIGTERM.
    await until(() => started, () => 'the fake did not start')
    capture.stop()
    await sleep(100)
    assert.equal(child.exitCode, null, 'SIGTERM alone does not bring it down')
    assert.equal(await exited, 'SIGKILL')
  } finally {
    restore()
  }
})
