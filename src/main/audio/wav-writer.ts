import { closeSync, openSync, writeSync } from 'node:fs'

// Writes mono float32 PCM as 16-bit WAV, bit by bit, during the meeting. The header is written again on
// close, with the final size.
export class WavWriter {
  private readonly fd: number
  private dataBytes = 0

  constructor(
    readonly file: string,
    private readonly sampleRate = 16000
  ) {
    this.fd = openSync(file, 'w')
    writeSync(this.fd, this.header())
  }

  write(samples: Float32Array): void {
    const bytes = Buffer.alloc(samples.length * 2)
    for (let i = 0; i < samples.length; i++) {
      const sample = Math.max(-1, Math.min(1, samples[i]))
      bytes.writeInt16LE(Math.round(sample * 32767), i * 2)
    }
    writeSync(this.fd, bytes)
    this.dataBytes += bytes.length
  }

  // Silence of `count` samples (a gap in the audio, see MeetingSession.resume).
  writeSilence(count: number): void {
    const bytes = Buffer.alloc(count * 2)
    writeSync(this.fd, bytes)
    this.dataBytes += bytes.length
  }

  close(): void {
    writeSync(this.fd, this.header(), 0, 44, 0)
    closeSync(this.fd)
  }

  private header(): Buffer {
    const header = Buffer.alloc(44)
    header.write('RIFF', 0, 'ascii')
    header.writeUInt32LE(36 + this.dataBytes, 4)
    header.write('WAVE', 8, 'ascii')
    header.write('fmt ', 12, 'ascii')
    header.writeUInt32LE(16, 16)
    header.writeUInt16LE(1, 20) // PCM
    header.writeUInt16LE(1, 22) // mono
    header.writeUInt32LE(this.sampleRate, 24)
    header.writeUInt32LE(this.sampleRate * 2, 28)
    header.writeUInt16LE(2, 32)
    header.writeUInt16LE(16, 34)
    header.write('data', 36, 'ascii')
    header.writeUInt32LE(this.dataBytes, 40)
    return header
  }
}
