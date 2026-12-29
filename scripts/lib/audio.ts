import { spawn } from 'node:child_process'
import path from 'node:path'
import type { Transcriber } from '../../src/main/transcription/types'
import type { PartialSegment, TranscriptSegment } from '../../src/shared/types'

// Parakeet Ultra executable built in development (npm run native:build).
export const ULTRA_HELPER = path.resolve(__dirname, '../../native/speech/.build/release/marola-transcriber')

// Live capture delivers audio in ~100 ms chunks; the scripts simulate that.
const CHUNK_SEC = 0.1

// Decodes any audio ffmpeg can read to mono float32 PCM at the given sample rate.
export function decodeWithFfmpeg(file: string, sampleRate: number): Promise<Float32Array> {
  return new Promise((resolve, reject) => {
    const ffmpeg = spawn(
      'ffmpeg',
      ['-nostdin', '-loglevel', 'error', '-i', file, '-f', 'f32le', '-ac', '1', '-ar', String(sampleRate), '-'],
      { stdio: ['ignore', 'pipe', 'inherit'] }
    )
    const chunks: Buffer[] = []
    ffmpeg.stdout.on('data', (data: Buffer) => chunks.push(data))
    ffmpeg.on('error', reject)
    ffmpeg.on('close', (code) => {
      if (code !== 0) return reject(new Error(`ffmpeg exited with code ${code}`))
      const bytes = Buffer.concat(chunks)
      // Copy to its own ArrayBuffer, aligned for Float32Array.
      const aligned = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length)
      resolve(new Float32Array(aligned))
    })
  })
}

// What the screen would have shown after each chunk: the new segments and the partial text.
export type Observer = (audioSec: number, segments: TranscriptSegment[], partial: PartialSegment | null) => void

// Feeds the audio to the transcriber in chunks, the same way live capture does.
export async function transcribeSamples(
  transcriber: Transcriber,
  audio: Float32Array,
  observe?: Observer
): Promise<TranscriptSegment[]> {
  const segments: TranscriptSegment[] = []
  const chunk = Math.round(CHUNK_SEC * transcriber.sampleRate)
  for (let i = 0; i < audio.length; i += chunk) {
    const found = await transcriber.accept(audio.subarray(i, i + chunk))
    segments.push(...found)
    observe?.(Math.min(i + chunk, audio.length) / transcriber.sampleRate, found, transcriber.partial())
  }
  const rest = await transcriber.flush()
  segments.push(...rest)
  observe?.(audio.length / transcriber.sampleRate, rest, null)
  return segments
}
