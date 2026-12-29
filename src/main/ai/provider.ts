// What writes the notes and answers the questions. Each provider only turns a prompt into text or
// JSON; what to ask lives in ../notes/generator.ts and ../chat.ts, the same for all of them.
export interface AiProvider {
  // One answer in the shape of a JSON Schema.
  json(request: AiRequest & { schema: Record<string, unknown> }): Promise<unknown>
  // A text answer. `onText` gets the text so far, for each piece that arrives; a provider that cannot
  // stream calls it once.
  ask(request: AiRequest, onText: (text: string) => void): AiAnswer
}

export interface AiRequest {
  system: string
  prompt: string
}

export interface AiAnswer {
  answer: Promise<string>
  cancel(): void
}

export const AI_TIMEOUT_MS = 5 * 60 * 1000

// The answer of a model that was asked for JSON but not forced into it may come in a code block.
export function parseJson(text: string): unknown {
  const body = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')
  return JSON.parse(body)
}
