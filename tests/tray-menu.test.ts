import assert from 'node:assert/strict'
import { test } from 'node:test'
import { trayMenu, type TrayActions } from '../src/main/tray-menu'

test('menu bar icon: "Copy last dictation" only with a dictation in the history, and copies on click', () => {
  let copied = 0
  const actions: TrayActions = {
    open: () => undefined,
    startMeeting: () => undefined,
    stopMeeting: () => undefined,
    copyLastDictation: () => copied++,
    quit: () => undefined
  }
  const item = (hasDictation: boolean) =>
    trayMenu({ recording: true, eventTitle: null, hasDictation }, actions).find((entry) => entry.label === 'Copy last dictation')
  assert.equal(item(false)?.enabled, false)
  const enabled = item(true)
  assert.equal(enabled?.enabled, true)
  ;(enabled?.click as () => void)()
  assert.equal(copied, 1)
  // While recording, the meeting item is still the one that stops.
  assert.deepEqual(
    trayMenu({ recording: true, eventTitle: null, hasDictation: true }, actions).map((entry) => entry.label ?? entry.type),
    ['Recording', 'separator', 'Open Marola', 'Stop meeting', 'Copy last dictation', 'separator', 'Quit Marola']
  )
})
