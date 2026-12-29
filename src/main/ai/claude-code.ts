import { readdirSync, statSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { ClaudeAccount } from '../../shared/types'
import { failure, findBinary, runCli } from './process'
import type { AiAnswer, AiProvider, AiRequest } from './provider'

const NAME = 'Claude Code'

interface CliResult {
  type?: string
  is_error?: boolean
  subtype?: string
  result?: string
  structured_output?: unknown
}

// The Claude Code CLI installed by the person, with the login they made in it. Marola runs the
// original binary and never reads or stores its token.
export class ClaudeCodeProvider implements AiProvider {
  constructor(
    private readonly command: string,
    private readonly configDir: string,
    // Model for --model; without it, the default of the account.
    private readonly model: string | null = null
  ) {}

  async json({ system, prompt, schema }: AiRequest & { schema: Record<string, unknown> }): Promise<unknown> {
    const { stdout, stderr } = await runCli({
      name: NAME,
      command: this.command,
      args: ['-p', '--output-format', 'json', '--json-schema', JSON.stringify(schema), ...this.common(system)],
      env: { CLAUDE_CONFIG_DIR: this.configDir },
      stdin: prompt
    }).result
    let result: CliResult
    try {
      result = JSON.parse(stdout)
    } catch {
      throw failure(NAME, stderr || stdout)
    }
    if (result.is_error || result.subtype !== 'success') throw failure(NAME, result.result ?? result.subtype)
    return result.structured_output
  }

  ask({ system, prompt }: AiRequest, onText: (text: string) => void): AiAnswer {
    let text = ''
    let final: CliResult | null = null
    const run = runCli({
      name: NAME,
      command: this.command,
      args: ['-p', '--output-format', 'stream-json', '--verbose', '--include-partial-messages', ...this.common(system)],
      env: { CLAUDE_CONFIG_DIR: this.configDir },
      stdin: prompt,
      onLine: (line) => {
        let event: CliResult & { event?: { type?: string; delta?: { type?: string; text?: string } } }
        try {
          event = JSON.parse(line)
        } catch {
          return
        }
        const delta = event.event?.delta
        if (event.type === 'stream_event' && event.event?.type === 'content_block_delta' && delta?.type === 'text_delta') {
          text += delta.text ?? ''
          onText(text)
        } else if (event.type === 'result') {
          final = event
        }
      }
    })
    const answer = run.result.then(({ stderr }) => {
      if (!final) throw failure(NAME, stderr)
      if (final.is_error || final.subtype !== 'success') throw failure(NAME, final.result ?? final.subtype)
      return (final.result ?? text).trim()
    })
    return { answer, cancel: run.cancel }
  }

  // Text only: no reading files or running commands, and no saved session.
  private common(system: string): string[] {
    return ['--tools', '', '--no-session-persistence', ...(this.model ? ['--model', this.model] : []), '--system-prompt', system]
  }
}

export function findClaudeBinary(): string | null {
  return (
    findBinary('claude', process.env.MAROLA_CLAUDE_PATH) ??
    findBinary('claude', path.join(os.homedir(), '.claude', 'local', 'claude'))
  )
}

// Configuration folders of Claude Code in ~/.claude and ~/.claude-*, with the account logged in to each.
export async function listClaudeAccounts(command: string): Promise<ClaudeAccount[]> {
  const home = os.homedir()
  const dirs = readdirSync(home)
    .filter((name) => name === '.claude' || /^\.claude-[\w-]+$/.test(name))
    .map((name) => path.join(home, name))
    .filter((dir) => statSync(dir).isDirectory())
  return Promise.all(
    dirs.map(async (configDir): Promise<ClaudeAccount> => {
      const name = path.basename(configDir)
      const label = name === '.claude' ? 'default' : name.replace(/^\.claude-/, '')
      try {
        const run = runCli({
          name: NAME,
          command,
          args: ['auth', 'status'],
          env: { CLAUDE_CONFIG_DIR: configDir },
          timeoutMs: 30_000
        })
        const status = JSON.parse((await run.result).stdout) as {
          loggedIn?: boolean
          email?: string
          orgName?: string
          subscriptionType?: string
        }
        return {
          configDir,
          label,
          loggedIn: status.loggedIn === true,
          email: status.email ?? null,
          organization: status.orgName ?? null,
          plan: status.subscriptionType ?? null
        }
      } catch {
        return { configDir, label, loggedIn: false, email: null, organization: null, plan: null }
      }
    })
  )
}
