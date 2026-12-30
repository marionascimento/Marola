import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import readline from 'node:readline'
import { t } from '../../shared/i18n'
import { AI_TIMEOUT_MS } from './provider'

const WINDOWS = process.platform === 'win32'

// Where a CLI is. An app opened from Finder does not inherit the PATH of the terminal.
export function findBinary(name: string, override: string | undefined): string | null {
  const home = os.homedir()
  const inPath = (process.env.PATH ?? '').split(path.delimiter).filter(Boolean)
  if (WINDOWS) {
    // The installers of the CLIs, then npm, which may not be in the PATH of an app opened at login.
    const dirs = [path.join(home, '.local', 'bin'), ...inPath, path.join(process.env.APPDATA ?? '', 'npm')]
    const files = dirs.flatMap((dir) => [path.join(dir, `${name}.exe`), path.join(dir, `${name}.cmd`)])
    return [override, ...files].find((file) => file && existsSync(file)) ?? null
  }
  const candidates = [
    override,
    path.join(home, '.local', 'bin', name),
    path.join('/opt/homebrew/bin', name),
    path.join('/usr/local/bin', name),
    ...inPath.map((dir) => path.join(dir, name))
  ]
  return candidates.find((candidate) => candidate && existsSync(candidate)) ?? null
}

// What the .cmd that npm creates for a CLI runs: its last line has "%dp0%\<path>" %*, a program or a script for
// Node. Running the .cmd itself would go through cmd.exe, which breaks arguments with quotes and line breaks.
export function shimTarget(shim: string, text: string): string | null {
  const match = /"%(?:~dp0|dp0%)\\?([^"%]+)"\s+%\*/.exec(text)
  return match && path.win32.join(path.win32.dirname(shim), match[1])
}

function programOf(command: string): { program: string; first: string[] } {
  if (!WINDOWS || !/\.cmd$/i.test(command)) return { program: command, first: [] }
  const target = shimTarget(command, readFileSync(command, 'utf8'))
  if (!target) throw new Error(t('Could not read how to run {file}.', { file: command }))
  if (!/\.[cm]?js$/i.test(target)) return { program: target, first: [] }
  const besides = path.join(path.dirname(command), 'node.exe')
  const node = existsSync(besides) ? besides : findBinary('node', path.join(process.env.ProgramFiles ?? '', 'nodejs', 'node.exe'))
  if (!node) throw new Error(t('Node.js was not found, and {file} needs it.', { file: command }))
  return { program: node, first: [target] }
}

// On Windows, ending a process leaves the ones it started: the CLIs from npm are a script that starts the real
// program.
function stopProcess(child: ChildProcess): void {
  if (WINDOWS && child.pid) execFile('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true }, () => {})
  else child.kill('SIGTERM')
}

export interface RunOptions {
  // Name shown in the errors ("Claude Code").
  name: string
  command: string
  args: string[]
  env?: Record<string, string>
  stdin?: string
  timeoutMs?: number
  onLine?(line: string): void
}

export interface RunResult {
  stdout: string
  stderr: string
}

// Runs a CLI in a temporary folder, so it does not load the instructions of any project. It resolves
// on any exit code: the output says what went wrong better than the code does.
export function runCli(options: RunOptions): { result: Promise<RunResult>; cancel(): void } {
  // The folder of the CLI goes first in the PATH: one installed with npm needs the `node` next to it.
  const PATH = [path.dirname(options.command), process.env.PATH].filter(Boolean).join(path.delimiter)
  const { program, first } = programOf(options.command)
  const child = spawn(program, [...first, ...options.args], {
    cwd: os.tmpdir(),
    windowsHide: true,
    env: { ...process.env, PATH, ...options.env }
  })
  const timeoutMs = options.timeoutMs ?? AI_TIMEOUT_MS
  let cancelled = false
  const result = new Promise<RunResult>((resolve, reject) => {
    let stdout = ''
    let stderr = ''
    const timer = setTimeout(() => {
      stopProcess(child)
      reject(new Error(t('{name} did not answer within {seconds} s.', { name: options.name, seconds: Math.round(timeoutMs / 1000) })))
    }, timeoutMs)
    child.stdout.setEncoding('utf8').on('data', (data: string) => (stdout += data))
    child.stderr.setEncoding('utf8').on('data', (data: string) => (stderr += data))
    if (options.onLine) readline.createInterface({ input: child.stdout }).on('line', options.onLine)
    child.on('error', (error) => {
      clearTimeout(timer)
      reject(error)
    })
    child.on('close', () => {
      clearTimeout(timer)
      if (cancelled) reject(new Error(t('Question cancelled.')))
      else resolve({ stdout, stderr })
    })
    // A CLI that exits before reading everything closes the pipe; the output has the reason.
    child.stdin.on('error', () => {})
    child.stdin.end(options.stdin ?? '')
  })
  return {
    result,
    cancel: () => {
      cancelled = true
      stopProcess(child)
    }
  }
}

export function failure(name: string, reason: string | null | undefined): Error {
  return new Error(t('{name} did not answer: {reason}', { name, reason: (reason?.trim() || t('unknown error')).slice(0, 300) }))
}
