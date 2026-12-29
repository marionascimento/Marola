// Runs in the AudioWorkletGlobalScope, in a 16 kHz audio context. Joins the 128-sample frames into blocks
// of about 100 ms and transfers them to the page.

// TypeScript does not ship the types of the AudioWorklet scope; the ones used here are declared.
declare const sampleRate: number
declare class AudioWorkletProcessor {
  readonly port: MessagePort
}
declare function registerProcessor(name: string, processor: new () => AudioWorkletProcessor): void

const BLOCK_SAMPLES = Math.round(sampleRate / 10)

class PcmTap extends AudioWorkletProcessor {
  private block = new Float32Array(BLOCK_SAMPLES)
  private filled = 0

  process(inputs: Float32Array[][]): boolean {
    // The node is configured as mono; channel 0 already has the mix.
    const input = inputs[0]?.[0]
    if (input) {
      let offset = 0
      while (offset < input.length) {
        const count = Math.min(input.length - offset, BLOCK_SAMPLES - this.filled)
        this.block.set(input.subarray(offset, offset + count), this.filled)
        this.filled += count
        offset += count
        if (this.filled === BLOCK_SAMPLES) {
          this.port.postMessage(this.block, [this.block.buffer])
          this.block = new Float32Array(BLOCK_SAMPLES)
          this.filled = 0
        }
      }
    }
    return true
  }
}

registerProcessor('marola-pcm-tap', PcmTap)

export {}
