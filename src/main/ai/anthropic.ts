import Anthropic from '@anthropic-ai/sdk'
import { t } from '../../shared/i18n'
import { failure } from './process'
import { AI_TIMEOUT_MS, parseJson, type AiAnswer, type AiProvider, type AiRequest } from './provider'

const NAME = 'Anthropic'
export const ANTHROPIC_MODEL = 'claude-opus-5-6'
const MAX_TOKENS = 64_000

// The Claude API, with the person's own key.
export class AnthropicProvider implements AiProvider {
  private readonly client: Anthropic

  constructor(
    apiKey: string,
    private readonly model: string = ANTHROPIC_MODEL
  ) {
    // Only the key given and the official address: nothing from the environment of the machine.
    this.client = new Anthropic({ apiKey, authToken: null, baseURL: 'https://api.anthropic.com', timeout: AI_TIMEOUT_MS })
  }

  async json({ schema, ...request }: AiRequest & { schema: Record<string, unknown> }): Promise<unknown> {
    return parseJson(await this.stream(request, () => {}, schema).answer)
  }

  ask(request: AiRequest, onText: (text: string) => void): AiAnswer {
    return this.stream(request, onText)
  }

  private stream({ system, prompt }: AiRequest, onText: (text: string) => void, schema?: Record<string, unknown>): AiAnswer {
    let cancelled = false
    const stream = this.client.beta.messages.stream({
      model: this.model,
      max_tokens: MAX_TOKENS,
      system,
      messages: [{ role: 'user', content: prompt }],
      ...(schema ? { output_config: { format: { type: 'json_schema', schema } } } : {}),
      // If the safety classifiers decline an ordinary meeting, the API tries again on another model.
      // Not every model accepts it, so only the default one asks for it.
      ...(this.model === ANTHROPIC_MODEL ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' } : {})
    })
    let text = ''
    stream.on('text', (delta) => {
      text += delta
      onText(text)
    })
    const answer = stream.finalMessage().then(
      (message) => {
        if (message.stop_reason !== 'end_turn') throw failure(NAME, stopReason(message.stop_reason))
        return message.content
          .flatMap((block) => (block.type === 'text' ? [block.text] : []))
          .join('')
          .trim()
      },
      (error: unknown) => {
        if (cancelled) throw new Error(t('Question cancelled.'))
        if (error instanceof Anthropic.AuthenticationError) throw failure(NAME, t('the API key was not accepted.'))
        if (error instanceof Anthropic.RateLimitError) throw failure(NAME, t('usage limit reached. Try again later.'))
        throw failure(NAME, error instanceof Error ? error.message : String(error))
      }
    )
    return {
      answer,
      cancel: () => {
        cancelled = true
        stream.abort()
      }
    }
  }
}

function stopReason(reason: string | null): string {
  if (reason === 'refusal') return t('the model declined this request.')
  if (reason === 'max_tokens') return t('the answer was too long.')
  return reason ?? ''
}
