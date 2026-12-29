// Transcribes an audio file and generates notes with a real AI, through the same path as the app. Uses
// quota from the chosen account or key. Usage:
//   npm run notes -- <audio> [--engine ultra|sherpa] [--channel system|mic] [--participants "Ana, Bruno"]
//     [--template daily] [--my-notes "deploy postponed\ncosts"] [--language meeting|en|pt-BR]
//     [--ai claude-code|codex|anthropic|openai] [--model sonnet] [--config-dir ~/.claude-work]
// claude-code uses --config-dir or CLAUDE_CONFIG_DIR; anthropic reads ANTHROPIC_API_KEY; openai reads
// OPENAI_API_KEY and OPENAI_BASE_URL. A single file does not separate the
// speakers, so every segment goes to the same channel (default: system, the participants).
import os from 'node:os'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { createAiProvider } from '../src/main/ai'
import { generateNotes } from '../src/main/notes/generator'
import { findTemplate } from '../src/shared/templates'
import { createEngine } from '../src/main/transcription/engine'
import { createVadTranscriber } from '../src/main/transcription/vad-transcriber'
import type { AiProviderId, AudioChannel, ClaudeModel, NotesLanguage, StoredSegment } from '../src/shared/types'
import { decodeWithFfmpeg, transcribeSamples, ULTRA_HELPER } from './lib/audio'

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      channel: { type: 'string', default: 'system' },
      participants: { type: 'string' },
      // Note template (src/shared/templates.ts) and the user's own notes, as in the app.
      template: { type: 'string' },
      'my-notes': { type: 'string' },
      language: { type: 'string', default: 'meeting' },
      ai: { type: 'string', default: 'claude-code' },
      model: { type: 'string' },
      engine: { type: 'string', default: 'ultra' },
      'config-dir': { type: 'string' },
      models: { type: 'string', default: process.env.MAROLA_MODELS_DIR ?? path.resolve('models') }
    }
  })
  const input = positionals[0]
  const channel = values.channel as AudioChannel
  if (!input || (channel !== 'mic' && channel !== 'system')) {
    console.error('Usage: npm run notes -- <audio> [--channel system|mic] [--ai claude-code|codex|anthropic|openai]')
    process.exit(2)
  }
  const provider = values.ai as AiProviderId
  const ai = createAiProvider(
    {
      claudeConfigDir: values['config-dir']?.replace(/^~/, os.homedir()) ?? null,
      claudeModel: (values.model as ClaudeModel | undefined) ?? null,
      ai: {
        provider,
        models: values.model ? { [provider]: values.model } : {},
        openaiBaseUrl: process.env.OPENAI_BASE_URL ?? null
      }
    },
    (name) => process.env[name === 'anthropic' ? 'ANTHROPIC_API_KEY' : 'OPENAI_API_KEY'] ?? null
  )

  console.error(`Transcribing ${path.basename(input)}...`)
  // As in the app: Parakeet Ultra (or --engine sherpa, where the participants become hotwords).
  const options = {
    modelsDir: values.models,
    engine: values.engine === 'sherpa' ? ('sherpa' as const) : ('ultra' as const),
    ultraHelper: ULTRA_HELPER,
    hotwords: values.participants?.split(',')
  }
  const engine = await createEngine(options)
  const transcriber = createVadTranscriber(options, engine)
  const audio = await decodeWithFfmpeg(input, transcriber.sampleRate)
  const segments: StoredSegment[] = (await transcribeSamples(transcriber, audio)).map((s) => ({ channel, ...s }))
  engine.close()
  console.error(`${segments.length} segments. Generating the notes with ${provider}...`)

  const start = performance.now()
  const { notes, people } = await generateNotes(ai, segments, {
    language: values.language as NotesLanguage,
    participants: values.participants,
    template: values.template ? findTemplate(values.template) : undefined,
    myNotes: values['my-notes']?.replace(/\\n/g, '\n')
  })
  console.log(JSON.stringify({ ...notes, people }, null, 2))
  console.error(`Notes generated in ${((performance.now() - start) / 1000).toFixed(1)} s.`)
}

main().catch((error: unknown) => {
  console.error(error)
  process.exit(1)
})
