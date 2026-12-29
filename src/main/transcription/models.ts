// Model files inside modelsDir. Kept apart from sherpa-engine.ts so the main process can check the models
// without loading the native addon.
export const PARAKEET_DIR = 'sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8'
export const SILERO_VAD_FILE = 'silero_vad.onnx'
// Parakeet's BPE vocabulary, generated from tokens.txt on the first meeting with hotwords (the model package
// does not bring the original bpe.vocab).
export const BPE_VOCAB_FILE = 'marola-bpe.vocab'
// Portuguese-only NeMo model (107 MB), used as a fallback when Parakeet slips into English in a Portuguese
// meeting. Optional: without it, Parakeet works alone.
export const PT_FALLBACK_DIR = 'sherpa-onnx-nemo-transducer-stt_pt_fastconformer_hybrid_large_pc-int8'
