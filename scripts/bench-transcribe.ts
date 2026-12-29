// Transcribes an audio file through the same path as live capture and measures speed, CPU and
// memory. Usage:
//   npm run bench -- <audio> [--engine ultra|sherpa] [--min-silence 1.0] [--max-speech 20] [--reference ref.txt] [--out transcript.txt]
// Options for the sherpa engine only: --threads 2, --model, --hotwords "a,b", --pt-fallback on|off.
// If there is a .txt with the same name as the audio, it is used as the WER reference.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { createEngine, type AsrEngine, type EngineName } from '../src/main/transcription/engine'
import { UltraEngine } from '../src/main/transcription/ultra-engine'
import { createVadTranscriber } from '../src/main/transcription/vad-transcriber'
import { decodeWithFfmpeg, transcribeSamples, ULTRA_HELPER } from './lib/audio'

const SAMPLE_RATE = 16000

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      engine: { type: 'string', default: 'ultra' },
      threads: { type: 'string', default: '2' },
      model: { type: 'string' },
      // Comma-separated terms, as in the app's vocabulary field.
      hotwords: { type: 'string' },
      // on | off: redo segments that slip into English with the Portuguese-only model.
      'pt-fallback': { type: 'string', default: 'on' },
      'min-silence': { type: 'string' },
      'max-speech': { type: 'string' },
      reference: { type: 'string' },
      out: { type: 'string' },
      models: { type: 'string', default: process.env.MAROLA_MODELS_DIR ?? path.resolve('models') }
    }
  })
  const input = positionals[0]
  if (!input) {
    console.error(
      'Usage: npm run bench -- <audio> [--engine ultra|sherpa] [--min-silence 1.0] [--max-speech 20] [--reference ref.txt] [--out transcript.txt]'
    )
    process.exit(2)
  }
  const referencePath = values.reference ?? input.replace(/\.[^./]+$/, '.txt')
  const reference = existsSync(referencePath) ? readFileSync(referencePath, 'utf8') : null

  const audio = await decodeWithFfmpeg(input, SAMPLE_RATE)
  const audioSec = audio.length / SAMPLE_RATE

  const engineName = values.engine as EngineName
  let cpu = process.cpuUsage()
  let start = performance.now()
  const options = {
    modelsDir: values.models,
    engine: engineName,
    ultraHelper: ULTRA_HELPER,
    model: values.model,
    portugueseFallback: values['pt-fallback'] !== 'off',
    hotwords: values.hotwords?.split(','),
    numThreads: Number(values.threads),
    minSilenceSec: values['min-silence'] === undefined ? undefined : Number(values['min-silence']),
    maxSpeechSec: values['max-speech'] === undefined ? undefined : Number(values['max-speech'])
  }
  const engine = await createEngine(options)
  const transcriber = createVadTranscriber(options, engine)
  const loadSec = (performance.now() - start) / 1000
  const loadCpuSec = cpuSeconds(process.cpuUsage(cpu))

  cpu = process.cpuUsage()
  start = performance.now()
  // Ultra runs in another process (marola-transcriber): its CPU time is added separately.
  const helperCpuBefore = helperCpuSeconds(engine)
  // Every partial text update and every final segment, in audio time, to know when the text of each
  // utterance appeared on screen.
  const updates: { startSec: number; atSec: number }[] = []
  let lastPartial = ''
  const segments = await transcribeSamples(transcriber, audio, (atSec, found, partial) => {
    for (const s of found) updates.push({ startSec: s.startSec, atSec })
    if (partial && partial.text !== lastPartial) updates.push({ startSec: partial.startSec, atSec })
    lastPartial = partial?.text ?? ''
  })
  const transcribeSec = (performance.now() - start) / 1000
  const transcribeCpuSec = cpuSeconds(process.cpuUsage(cpu)) + helperCpuSeconds(engine) - helperCpuBefore
  engine.close()

  for (const s of segments) {
    console.log(`[${clock(s.startSec)} - ${clock(s.endSec)}] ${s.text}`)
  }
  const hypothesis = segments.map((s) => s.text).join(' ')
  if (values.out) writeFileSync(values.out, hypothesis + '\n')

  const cores = os.cpus()
  console.log('\n--- Result')
  console.log(`Machine:               ${cores[0]?.model ?? '?'} (${cores.length} cores)`)
  console.log(
    `Engine:                ${engineName === 'ultra' ? 'Parakeet Ultra (FluidAudio, Neural Engine)' : `sherpa, ${values.model ?? 'Parakeet V3'}, ${values.threads} threads`}`
  )
  console.log(`Audio:                 ${clock(audioSec)} (${segments.length} speech segments)`)
  console.log(`Load models:           ${loadSec.toFixed(1)} s (CPU ${loadCpuSec.toFixed(1)} s)`)
  console.log(
    `Transcribe:            ${transcribeSec.toFixed(1)} s, ${(audioSec / transcribeSec).toFixed(1)}x faster than real time`
  )
  console.log(
    `Transcription CPU:     ${transcribeCpuSec.toFixed(1)} s (${(transcribeCpuSec / transcribeSec).toFixed(1)} cores busy on average)`
  )
  console.log(
    `Live CPU (estimate):   ${((transcribeCpuSec / audioSec) * 100).toFixed(1)}% of one core, on average, during the meeting`
  )
  console.log(`Peak memory (RSS):     ${(process.resourceUsage().maxRSS / 1024).toFixed(0)} MB`)
  // Delay between the start of each utterance and its first text on screen: the first update that covers
  // the start of the utterance and came after it (the partial may belong to a group that started earlier
  // and is still going).
  const delays = segments
    .map((s) => {
      const first = updates.find((u) => u.startSec <= s.startSec + 0.5 && u.atSec >= s.startSec + 0.3)
      return first ? first.atSec - s.startSec : null
    })
    .filter((delay): delay is number => delay !== null)
    .sort((a, b) => a - b)
  if (delays.length > 0) {
    const median = delays[Math.floor(delays.length / 2)]
    const p90 = delays[Math.min(delays.length - 1, Math.floor(delays.length * 0.9))]
    console.log(`First text on screen:  ${median.toFixed(1)} s after the utterance starts (median; p90 ${p90.toFixed(1)} s)`)
  }
  if (reference) {
    const { errors, words } = wordErrors(reference, hypothesis)
    console.log(
      `WER:                   ${((errors / words) * 100).toFixed(1)}% (${errors} errors in ${words} words of ${path.basename(referencePath)})`
    )
  }
}

// WER with simple normalization: lowercase, no punctuation. Numbers spelled out in the reference and
// written as digits in the transcript count as errors.
function wordErrors(reference: string, hypothesis: string): { errors: number; words: number } {
  const ref = normalize(reference)
  const hyp = normalize(hypothesis)
  let previous = Array.from({ length: hyp.length + 1 }, (_, j) => j)
  for (let i = 1; i <= ref.length; i++) {
    const current = [i]
    for (let j = 1; j <= hyp.length; j++) {
      const substitution = previous[j - 1] + (ref[i - 1] === hyp[j - 1] ? 0 : 1)
      current[j] = Math.min(substitution, previous[j] + 1, current[j - 1] + 1)
    }
    previous = current
  }
  return { errors: previous[hyp.length], words: ref.length }
}

function normalize(text: string): string[] {
  return text
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean)
}

// CPU time used so far by marola-transcriber, read from ps ("1:02.53" or "0:00.12").
function helperCpuSeconds(engine: AsrEngine): number {
  const pid = engine instanceof UltraEngine ? engine.pid : undefined
  if (!pid) return 0
  const time = execFileSync('ps', ['-o', 'cputime=', '-p', String(pid)], { encoding: 'utf8' }).trim()
  return time.split(':').reduce((total, part) => total * 60 + Number(part), 0)
}

function cpuSeconds(usage: NodeJS.CpuUsage): number {
  return (usage.user + usage.system) / 1e6
}

function clock(sec: number): string {
  const m = Math.floor(sec / 60)
  const s = Math.floor(sec % 60)
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

main().catch((error: unknown) => {
  console.error(error)
  process.exit(1)
})
