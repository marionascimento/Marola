import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { MenuItemConstructorOptions } from 'electron'
import { appMenu } from '../src/main/app-menu'

const items = (menu: MenuItemConstructorOptions[]): MenuItemConstructorOptions[] =>
  menu.flatMap((item) => [item, ...(Array.isArray(item.submenu) ? items(item.submenu) : [])])

test('app menu: with the menu bar icon, Cmd+Q closes the window and quitting is only in the icon', () => {
  let closed = 0
  const menu = items(appMenu('mac', true, { closeWindow: () => closed++ }))
  assert.equal(menu.some((item) => item.role === 'quit'), false)
  const commandQ = menu.find((item) => item.accelerator === 'CommandOrControl+Q')
  assert.equal(commandQ?.label, 'Close window')
  ;(commandQ?.click as () => void)()
  assert.equal(closed, 1)
  // The rest of the default menu stays: copy and paste in the fields, reload, minimize.
  assert.deepEqual(
    menu.filter((item) => item.role?.endsWith('Menu')).map((item) => item.role),
    ['appMenu', 'fileMenu', 'editMenu', 'viewMenu', 'windowMenu']
  )
})

test('app menu: without the menu bar icon, Cmd+Q quits the app', () => {
  const menu = items(appMenu('mac', false, { closeWindow: () => assert.fail('must not only close the window') }))
  assert.equal(menu.some((item) => item.role === 'quit'), true)
  assert.equal(menu.some((item) => item.accelerator === 'CommandOrControl+Q'), false)
})

test('app menu: on Windows there is no app menu, and copy, paste and zoom stay', () => {
  const menu = appMenu('windows', true, { closeWindow: () => {} })
  assert.deepEqual(menu.map((item) => item.role), ['fileMenu', 'editMenu', 'viewMenu', 'windowMenu'])
})
