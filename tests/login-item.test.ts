import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { HIDDEN_FLAG } from '../src/main/platform/hidden-flag'
import { LaunchAgent, loginPlist } from '../src/main/platform/mac/login-item'

test('open at login: the LaunchAgent opens the app hidden, with the project path, and goes away when turned off', { skip: process.platform !== 'darwin' && 'only on macOS' }, () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'marola-login-'))
  try {
    const app = '/Users/ana/Projects & Co/Marola/.dev/Marola.app/Contents/MacOS/Marola'
    const item = new LaunchAgent(dir, [app, '/Users/ana/Projects & Co/Marola'])
    assert.equal(item.enabled(), false)
    item.set(true)
    assert.equal(item.enabled(), true)
    const file = path.join(dir, 'local.marola.plist')
    // macOS plutil reads the file like launchd does: the & in the path must be escaped.
    const parsed = JSON.parse(execFileSync('plutil', ['-convert', 'json', '-o', '-', file], { encoding: 'utf8' }))
    assert.deepEqual(parsed.ProgramArguments, [app, '/Users/ana/Projects & Co/Marola', HIDDEN_FLAG])
    assert.equal(parsed.Label, 'local.marola')
    assert.equal(parsed.RunAtLoad, true)
    assert.match(readFileSync(file, 'utf8'), /Projects &amp; Co/)
    item.set(false)
    assert.equal(item.enabled(), false)
    // Turning it off again does not fail.
    item.set(false)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('open at login: on launch, an item that opens this executable or one that is gone is updated to open this app', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'marola-login-'))
  try {
    const file = path.join(dir, 'local.marola.plist')
    const item = new LaunchAgent(dir, ['/Users/ana/Marola/.dev/Marola.app/Contents/MacOS/Marola', '/Users/ana/Marola'])
    // Off stays off.
    item.refresh()
    assert.equal(item.enabled(), false)
    // The executable of the item no longer exists.
    writeFileSync(file, loginPlist(['/Users/ana/Projects & Co/.dev/Marola.app/Contents/MacOS/Electron', '/Users/ana/Marola', HIDDEN_FLAG]))
    item.refresh()
    assert.equal(readFileSync(file, 'utf8'), loginPlist(['/Users/ana/Marola/.dev/Marola.app/Contents/MacOS/Marola', '/Users/ana/Marola', HIDDEN_FLAG]))
    // So is the same executable without the project path.
    writeFileSync(file, loginPlist(['/Users/ana/Marola/.dev/Marola.app/Contents/MacOS/Marola', HIDDEN_FLAG]))
    item.refresh()
    assert.equal(readFileSync(file, 'utf8'), loginPlist(['/Users/ana/Marola/.dev/Marola.app/Contents/MacOS/Marola', '/Users/ana/Marola', HIDDEN_FLAG]))
    // An item that still opens another Marola (here, an executable that exists, with an & in the path) stays.
    const other = mkdtempSync(path.join(os.tmpdir(), 'Marola & Co-'))
    try {
      const program = path.join(other, 'Marola')
      writeFileSync(program, '')
      writeFileSync(file, loginPlist([program, HIDDEN_FLAG]))
      item.refresh()
      assert.equal(readFileSync(file, 'utf8'), loginPlist([program, HIDDEN_FLAG]))
    } finally {
      rmSync(other, { recursive: true, force: true })
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
