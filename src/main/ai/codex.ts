import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { failure, findBinary, runCli } from './process'
import { parseJson, type AiAnswer, type AiProvider, type AiRequest } from './provider'

const NAME = 'Codex'

// The transcript is text from other people: Codex must only write, never act on what it says. These
// features give it tools; the ones this version of the CLI has on are turned off.
const TOOL_FEATURES = [
  'shell_tool',
  'unified_exec',
  'code_mode_host',
  'apps',
  'plugins',
  'browser_use',
  'browser_use_external',
  'computer_use',
  'in_app_browser',
  'view_image',
  'image_generation',
  'multi_agent',
  'goals',
  'sleep_tool',
  'hooks',
  'tool_suggest'
]

// The Codex CLI installed by the person, with the login they made in it (ChatGPT plan or API key).
// Marola never reads or stores its token.
export class CodexProvider implements AiProvider {
  constructor(
    private readonly command: string,
    private readonly model: string | null = null
  ) {}

  async json({ schema, ...request }: AiRequest & { schema: Record<string, unknown> }): Promise<unknown> {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'marola-codex-'))
    try {
      const file = path.join(dir, 'schema.json')
      writeFileSync(file, JSON.stringify(schema))
      return parseJson(await this.exec(request, ['--output-schema', file]).answer)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }

  // `codex exec` sends each message whole, so the answer appears at once.
  ask(request: AiRequest, onText: (text: string) => void): AiAnswer {
    const run = this.exec(request, [])
    return {
      cancel: run.cancel,
      answer: run.answer.then((text) => {
        onText(text)
        return text
      })
    }
  }

  private exec({ system, prompt }: AiRequest, extra: string[]): AiAnswer {
    let cancelled = false
    let cancelRun: (() => void) | null = null
    const start = async (): Promise<string> => {
      const disabled = await enabledToolFeatures(this.command)
      let text = ''
      let error = ''
      const run = runCli({
        name: NAME,
        command: this.command,
        args: [
          'exec',
          '--skip-git-repo-check',
          '--ephemeral',
          '--ignore-user-config',
          '--ignore-rules',
          '--sandbox',
          'read-only',
          ...disabled.flatMap((feature) => ['--disable', feature]),
          '-c',
          'web_search="disabled"',
          '-c',
          'approval_policy="never"',
          '-c',
          // A JSON string is also a valid TOML string.
          `developer_instructions=${JSON.stringify(system)}`,
          ...(this.model ? ['--model', this.model] : []),
          ...extra,
          '--json',
          '-'
        ],
        stdin: prompt,
        onLine: (line) => {
          let event: { type?: string; message?: string; error?: { message?: string }; item?: { type?: string; text?: string } }
          try {
            event = JSON.parse(line)
          } catch {
            return
          }
          // The last message is the answer; the ones before it are progress notes.
          if (event.type === 'item.completed' && event.item?.type === 'agent_message') text = event.item.text ?? ''
          else if (event.type === 'turn.failed') error = event.error?.message ?? 'turn failed'
          else if (event.type === 'error') error ||= event.message ?? ''
        }
      })
      cancelRun = run.cancel
      if (cancelled) run.cancel()
      const { stderr } = await run.result
      if (!text) throw failure(NAME, error || stderr)
      return text.trim()
    }
    return {
      answer: start(),
      cancel: () => {
        cancelled = true
        cancelRun?.()
      }
    }
  }
}

export function findCodexBinary(): string | null {
  return findBinary('codex', process.env.MAROLA_CODEX_PATH)
}

// `codex features list` prints "name  stage  true|false". An unknown name makes the CLI fail, so only
// the ones it lists are used.
async function enabledToolFeatures(command: string): Promise<string[]> {
  const { stdout } = await runCli({ name: NAME, command, args: ['features', 'list'], timeoutMs: 30_000 }).result
  return toolFeatures(stdout)
}

export function toolFeatures(list: string): string[] {
  const enabled = new Set(
    list
      .split('\n')
      .map((line) => line.trim().split(/\s+/))
      .filter((columns) => columns.at(-1) === 'true')
      .map((columns) => columns[0])
  )
  return TOOL_FEATURES.filter((feature) => enabled.has(feature))
}
