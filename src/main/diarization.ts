import { app } from 'electron'
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import type { SpeakerTurn } from '../shared/speakers'
import { isPackaged } from './packaged'

const TIMEOUT_MS = 10 * 60 * 1000

// Native diarizer (native/speech, FluidAudio). In the packaged app it goes in Resources.
function diarizerPath(): string {
  if (process.env.MAROLA_DIARIZER) return process.env.MAROLA_DIARIZER
  return isPackaged
    ? path.join(process.resourcesPath, 'marola-diarizer')
    : path.join(app.getAppPath(), 'native', 'speech', '.build', 'release', 'marola-diarizer')
}

// Who spoke when in a WAV. The FluidAudio models live in modelsDir/fluidaudio and are downloaded from Hugging
// Face the first time; the audio never leaves the machine.
export function diarize(wavFile: string, modelsDir: string): Promise<SpeakerTurn[]> {
  const helper = diarizerPath()
  if (!existsSync(helper)) return Promise.reject(new Error('diarizer not found; run npm run native:build'))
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
