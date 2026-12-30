import { PARAKEET_DIR, SILERO_VAD_FILE } from './models'

export interface ModelFile {
  // Inside modelsDir, with `/`.
  path: string
  url: string
  size: number
  sha256: string
}

// Fixed revisions, checked after the download: a file changed at the source is refused, and everybody gets the
// models that were measured. These are the same files as in the package that scripts/download-models.sh uses.
export const VAD_MODEL: ModelFile = {
  path: SILERO_VAD_FILE,
  url: 'https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/silero_vad.onnx',
  size: 643_854,
  sha256: '9e2449e1087496d8d4caba907f23e0bd3f78d91fa552479bb9c23ac09cbb1fd6'
}

const PARAKEET_URL =
  'https://huggingface.co/csukuangfj/sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8/resolve/2bda32ec70b097a55adaa07d9a7173915b43cc78'
const parakeet = (name: string, size: number, sha256: string): ModelFile => ({
  path: `${PARAKEET_DIR}/${name}`,
  url: `${PARAKEET_URL}/${name}`,
  size,
  sha256
})

export const PARAKEET_MODEL: ModelFile[] = [
  parakeet('decoder.int8.onnx', 11_845_275, '179e50c43d1a9de79c8a24149a2f9bac6eb5981823f2a2ed88d655b24248db4e'),
  parakeet('encoder.int8.onnx', 652_184_281, 'acfc2b4456377e15d04f0243af540b7fe7c992f8d898d751cf134c3a55fd2247'),
  parakeet('joiner.int8.onnx', 6_355_277, '3164c13fc2821009440d20fcb5fdc78bff28b4db2f8d0f0b329101719c0948b3'),
  parakeet('tokens.txt', 93_939, 'd58544679ea4bc6ac563d1f545eb7d474bd6cfa467f0a6e2c1dc1c7d37e3c35d')
]

// Parakeet Ultra is downloaded and compiled by marola-transcriber (FluidAudio), into this folder.
export const ULTRA_DIR = 'parakeet-ultra'
export const ULTRA_SIZE = 632_000_000
export const ULTRA_FILES = ['Preprocessor', 'Encoder', 'Decoder', 'JointDecisionv3']
  .map((name) => `${ULTRA_DIR}/${name}.mlmodelc/weights/weight.bin`)
  .concat(`${ULTRA_DIR}/parakeet_vocab.json`)
