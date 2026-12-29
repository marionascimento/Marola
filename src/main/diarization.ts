import { spawn } from 'node:child_process'
import path from 'node:path'
import type { SpeakerTurn } from '../shared/speakers'
import { platform } from './platform'

const TIMEOUT_MS = 10 * 60 * 1000

// Who spoke when in a WAV, through the native diarizer (native/speech, FluidAudio). The FluidAudio models live
// in modelsDir/fluidaudio and are downloaded from Hugging Face the first time; the audio never leaves the
// machine.
export function diarize(wavFile: string, modelsDir: string): Promise<SpeakerTurn[]> {
  const helper = platform.helper('marola-diarizer')
  if (!helper) return Promise.reject(new Error('diarizer not found; run npm run native:build'))
  return new Promise((resolve, reject) => {
    const child = spawn(helper, [wavFile, '--models-dir', path.join(modelsDir, 'fluidaudio')])
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (data: Buffer) => (stdout += data.toString('utf8')))
    child.stderr.on('data', (data: Buffer) => (stderr += data.toString('utf8')))
    const timer = setTimeout(() => child.kill('SIGTERM'), TIMEOUT_MS)
    child.on('error', (error) => {
      clearTimeout(timer)
      reject(error)
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      if (code !== 0) {
        const reason = stderr.trim().split('\n').filter((line) => line.startsWith('marola-diarizer')).pop()
        return reject(new Error(reason ?? `diarizer exited with code ${code}`))
      }
      try {
        const result = JSON.parse(stdout) as { segments: { speaker: string; start: number; end: number }[] }
        resolve(result.segments.map((s) => ({ speaker: s.speaker, startSec: s.start, endSec: s.end })))
      } catch {
        reject(new Error('unexpected response from the diarizer'))
      }
    })
  })
}
