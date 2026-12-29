// Entry point of the transcription utilityProcess. Only this process loads the native sherpa-onnx addon (VAD
// and, if chosen, the sherpa engine) and talks to marola-transcriber (Ultra engine); the main process talks
// to it through messages.
import { setLocale } from '../../shared/i18n'
import { createEngine, type AsrEngine } from './engine'
import type { Transcriber } from './types'
import { createVadTranscriber, type TranscriberOptions } from './vad-transcriber'
import type { WorkerRequest, WorkerResponse } from './worker-protocol'

let options: TranscriberOptions | null = null
let engine: AsrEngine | null = null
const channels = new Map<string, Transcriber>()

function reply(response: WorkerResponse): void {
  process.parentPort.postMessage(response)
}

function channel(name: string): Transcriber {
  if (!options || !engine) throw new Error('transcription worker not initialized')
  let transcriber = channels.get(name)
  if (!transcriber) {
    transcriber = createVadTranscriber(options, engine)
    channels.set(name, transcriber)
  }
  return transcriber
}

async function handle(request: WorkerRequest): Promise<void> {
  try {
    switch (request.type) {
      case 'init':
        setLocale(request.locale)
        options = request.options
        engine = await createEngine(options)
        reply({ id: request.id, ok: true, sampleRate: 16000, engine: engine.name })
        return
      case 'accept': {
        const transcriber = channel(request.channel)
        const segments = await transcriber.accept(request.samples)
        reply({ id: request.id, ok: true, segments, partial: transcriber.partial() })
        return
      }
      case 'flush': {
        const segments = await channel(request.channel).flush()
        reply({ id: request.id, ok: true, segments, partial: null })
        return
      }
      case 'close':
        channels.get(request.channel)?.close()
        channels.delete(request.channel)
        reply({ id: request.id, ok: true })
        return
    }
  } catch (error) {
    reply({ id: request.id, ok: false, error: error instanceof Error ? error.message : String(error) })
  }
}

// One message at a time, in order of arrival: the VADs keep state between blocks, and decoding waits for
// marola-transcriber, which runs in another process.
let queue: Promise<void> = Promise.resolve()
process.parentPort.on('message', (event) => {
  const request = event.data as WorkerRequest
  queue = queue.then(() => handle(request))
})
