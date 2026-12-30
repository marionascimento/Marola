// Tests the Windows installer of dist/ on a machine that can be changed (CI): installs, runs e2e-basic on the
// installed app, uninstalls, and checks what stays behind.
import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { ROOT } from './lib/data-dir.mjs'
import { sleep } from './lib/devtools.mjs'
import { reporter } from './lib/e2e.mjs'

if (process.platform !== 'win32' || !process.env.CI) throw new Error('This installs and removes Marola: only for Windows in CI')

const { check, finish } = reporter()
const dist = path.join(ROOT, 'dist')
const setup = readdirSync(dist).find((name) => /^Marola-Setup-.*\.exe$/.test(name))
if (!setup) throw new Error('Run this first: npm run package:win')
const installed = path.join(process.env.LOCALAPPDATA, 'Programs', 'marola')
const shortcut = path.join(process.env.APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Marola.lnk')
const loginItem = () =>
  spawnSync('reg', ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run', '/v', 'local.marola.app']).status === 0

const setupRun = spawnSync(path.join(dist, setup), ['/S'], { stdio: 'inherit' })
check(setupRun.status === 0 && existsSync(path.join(installed, 'Marola.exe')), 'installs for the current user')
check(existsSync(shortcut), 'the Start menu has Marola')

const e2e = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'e2e-basic.mjs'), installed], {
  stdio: 'inherit',
  env: { ...process.env, MAROLA_E2E_LOGIN_ITEM: '1' }
})
check(e2e.status === 0, 'the installed app passes e2e-basic')
check(loginItem(), 'open at login is in the registry')

// The uninstaller copies itself to a temporary folder and goes on from there.
spawnSync(path.join(installed, 'Uninstall Marola.exe'), ['/S'], { stdio: 'inherit' })
for (let i = 0; i < 60 && (existsSync(path.join(installed, 'Marola.exe')) || loginItem() || existsSync(shortcut)); i++) await sleep(500)
check(!existsSync(path.join(installed, 'Marola.exe')), 'uninstalling removes the app')
check(!existsSync(shortcut) && !loginItem(), 'uninstalling removes the shortcut and the login item')
finish('installer')
