// Data folder of a test (MAROLA_DATA_DIR), with the interface already in English before the app opens:
// the scripts drive it by text, and by default it follows the language of the Mac.
import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import path from 'node:path'

export const ROOT = path.resolve(import.meta.dirname, '..', '..')

export function prepareDataDir(folder) {
  mkdirSync(folder, { recursive: true })
  const tsx = path.join(ROOT, 'node_modules', 'tsx', 'dist', 'cli.mjs')
  execFileSync(process.execPath, [tsx, path.join(ROOT, 'scripts', 'lib', 'set-language.ts'), folder, 'en'], { stdio: ['ignore', 'inherit', 'inherit'] })
  return folder
}
