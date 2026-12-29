import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import readline from 'node:readline'
import { t } from '../../shared/i18n'
import { AI_TIMEOUT_MS } from './provider'

// Where a CLI is. An app opened from Finder does not inherit the PATH of the terminal.
export function findBinary(name: string, override: string | undefined): string | null {
  const home = os.homedir()
  const candidates = [
    override,
    path.join(home, '.local', 'bin', name),
    path.join('/opt/homebrew/bin', name),
    path.join('/usr/local/bin', name),
    ...(process.env.PATH ?? '').split(path.delimiter).map((dir) => path.join(dir, name))
  ]
  return candidates.find((candidate) => candidate && existsSync(candidate)) ?? null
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
  const child = spawn(options.command, options.args, {
    cwd: os.tmpdir(),
    env: { ...process.env, PATH, ...options.env }
  })
  const timeoutMs = options.timeoutMs ?? AI_TIMEOUT_MS
  let cancelled = false
  const result = new Promise<RunResult>((resolve, reject) => {
    let stdout = ''
    let stderr = ''
    const timer = setTimeout(() => {
      child.kill('SIGTERM')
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
      child.kill('SIGTERM')
    }
  }
}

export function failure(name: string, reason: string | null | undefined): Error {
  return new Error(t('{name} did not answer: {reason}', { name, reason: (reason?.trim() || t('unknown error')).slice(0, 300) }))
}
