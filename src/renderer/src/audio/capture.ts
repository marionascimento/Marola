import { t } from '../../../shared/i18n'
import workletUrl from './pcm-worklet.ts?worker&url'

// Sample rate the transcriber expects. Chromium resamples the input to the rate of the context.
const SAMPLE_RATE = 16000

export interface Capture {
  // RMS volume of the last block, from 0 to 1, for the meter on screen.
  level(): number
  // The track ended (for example, the microphone was disconnected).
  ended(): boolean
  // Name of the open microphone and its group, which matches the group of "Default" while it is the default
  // microphone of the system.
  label(): string
  groupId(): string
  stop(): void
}

// Microphone as mono float32 PCM at 16 kHz, in blocks of about 100 ms. System audio does not go through
// here: each operating system has its own way (src/main/platform). `processing` overrides the
// Chromium processing (dictation turns off echo cancellation and automatic gain).
export async function startMicrophoneCapture(
  onBlock: (samples: Float32Array) => void,
  processing: { echoCancellation?: boolean; noiseSuppression?: boolean; autoGainControl?: boolean } = {}
): Promise<Capture> {
  const stream = await navigator.mediaDevices.getUserMedia({
    // Reduces the echo of other voices leaking from the speakers into the microphone. With headphones there
    // is no such problem.
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, ...processing, channelCount: 1 },
    video: false
  })
  return tapStream(stream, onBlock)
}

// The audio of a stream as mono blocks; stopping the capture stops the whole stream.
export async function tapStream(stream: MediaStream, onBlock: (samples: Float32Array) => void): Promise<Capture> {
  const [track] = stream.getAudioTracks()
  if (!track) {
    stream.getTracks().forEach((item) => item.stop())
    throw new Error(t('No audio found.'))
  }
  const context = new AudioContext({ sampleRate: SAMPLE_RATE })
  await context.audioWorklet.addModule(workletUrl)
  const source = context.createMediaStreamSource(stream)
  const tap = new AudioWorkletNode(context, 'marola-pcm-tap', {
    channelCount: 1,
    channelCountMode: 'explicit',
    channelInterpretation: 'speakers'
  })
  let level = 0
  tap.port.onmessage = (event: MessageEvent<Float32Array>) => {
    level = rms(event.data)
    onBlock(event.data)
  }
  // The worklet only runs when connected to the destination; it writes nothing to the output, so nothing is
  // played on the speakers.
  source.connect(tap)
  tap.connect(context.destination)

  return {
    level: () => level,
    ended: () => track.readyState === 'ended',
    label: () => track.label,
    groupId: () => track.getSettings().groupId ?? '',
    stop: () => {
      tap.port.onmessage = null
      source.disconnect()
      tap.disconnect()
      stream.getTracks().forEach((item) => item.stop())
      void context.close()
    }
  }
}

export function rms(samples: Float32Array): number {
  let sum = 0
  for (const s of samples) sum += s * s
  return Math.sqrt(sum / samples.length)
}
