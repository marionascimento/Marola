import { t } from '../../shared/i18n'
import { failure } from './process'
import { AI_TIMEOUT_MS, parseJson, type AiAnswer, type AiProvider, type AiRequest } from './provider'

const NAME = 'OpenAI'
export const OPENAI_URL = 'https://api.openai.com/v1'

// The meetings and the key go to this address: without encryption (http), only this Mac or the local
// network. URL turns every way of writing an IPv4 address into the usual four numbers.
export function validServer(value: string): boolean {
  const url = URL.canParse(value) ? new URL(value) : null
  if (url?.protocol === 'https:') return true
  if (url?.protocol !== 'http:') return false
  return (
    ['localhost', '[::1]'].includes(url.hostname) ||
    /^[\w-]+\.local$/.test(url.hostname) ||
    /^(127\.\d+|10\.\d+|192\.168|172\.(1[6-9]|2\d|3[01]))\.\d+\.\d+$/.test(url.hostname)
  )
}

interface Chunk {
  error?: { message?: string }
  choices?: { delta?: { content?: string | null; refusal?: string | null }; finish_reason?: string | null }[]
}

// The Chat Completions API, which OpenAI and most local or hosted servers speak (Ollama, LM Studio,
// OpenRouter...). A local server usually needs no key.
export class OpenAiProvider implements AiProvider {
  constructor(
    private readonly model: string,
    private readonly apiKey: string | null,
    private readonly baseUrl: string = OPENAI_URL
  ) {}

  async json({ schema, ...request }: AiRequest & { schema: Record<string, unknown> }): Promise<unknown> {
    const format = { type: 'json_schema', json_schema: { name: 'answer', strict: true, schema } }
    // The schema also goes in the prompt: some compatible servers ignore response_format.
    const system = `${request.system}\n\nAnswer only with JSON that follows this JSON Schema:\n${JSON.stringify(schema)}`
    return parseJson(await this.stream({ ...request, system }, () => {}, { response_format: format }).answer)
  }

  ask(request: AiRequest, onText: (text: string) => void): AiAnswer {
    return this.stream(request, onText, {})
  }

  private stream({ system, prompt }: AiRequest, onText: (text: string) => void, extra: object): AiAnswer {
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(AI_TIMEOUT_MS)])
    const body = {
      model: this.model,
      stream: true,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: prompt }
      ],
      ...extra
    }
    const request = async (): Promise<string> => {
      const response = await fetch(`${this.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(this.apiKey ? { authorization: `Bearer ${this.apiKey}` } : {}) },
        body: JSON.stringify(body),
        signal
      })
      if (!response.ok || !response.body) throw new Error(await errorReason(response))
      let text = ''
      let finish: string | null = null
      for await (const data of serverEvents(response.body)) {
        if (data === '[DONE]') break
        const chunk = JSON.parse(data) as Chunk
        if (chunk.error) throw new Error(chunk.error.message ?? '')
        const choice = chunk.choices?.[0]
        if (choice?.delta?.refusal) throw new Error(t('the model declined this request.'))
        if (choice?.delta?.content) {
          text += choice.delta.content
          onText(text)
        }
        finish = choice?.finish_reason ?? finish
      }
      if (finish === 'length') throw new Error(t('the answer was too long.'))
      if (finish === 'content_filter') throw new Error(t('the model declined this request.'))
      if (!text.trim()) throw new Error(t('the answer came back empty.'))
      return text.trim()
    }
    return {
      cancel: () => controller.abort(),
      answer: request().catch((error: unknown) => {
        if (controller.signal.aborted) throw new Error(t('Question cancelled.'))
        const cause = error instanceof Error && error.cause instanceof Error ? ` (${error.cause.message})` : ''
        throw failure(NAME, `${error instanceof Error ? error.message : String(error)}${cause}`)
      })
    }
  }
}

async function errorReason(response: Response): Promise<string> {
  if (response.status === 401) return t('the API key was not accepted.')
  if (response.status === 429) return t('usage limit reached. Try again later.')
  const text = await response.text()
  try {
    return (JSON.parse(text) as { error?: { message?: string } }).error?.message ?? `HTTP ${response.status}`
  } catch {
    return `HTTP ${response.status}`
  }
}

// The `data:` lines of a stream of server-sent events, whole even when a chunk cuts one in half.
export async function* serverEvents(body: AsyncIterable<Uint8Array>): AsyncGenerator<string> {
  const decoder = new TextDecoder()
  let buffer = ''
  for await (const chunk of body) {
    buffer += decoder.decode(chunk, { stream: true })
    const lines = buffer.split(/\r?\n/)
    buffer = lines.pop() ?? ''
    for (const line of lines) if (line.startsWith('data:')) yield line.slice(5).trim()
  }
  if (buffer.startsWith('data:')) yield buffer.slice(5).trim()
}
