# Third-party notices

Marola's own code is under the [MIT License](LICENSE). It relies on the work below, each under its own license.

## Speech models

Marola does not include any model. The app downloads them to your computer the first time (or `npm run models:download`, from the source).

| Model | Author | License | Used for |
|---|---|---|---|
| [Parakeet Ultra, Core ML](https://huggingface.co/FluidInference/parakeet-ultra-coreml) | Core ML conversion by FluidInference, from [Parakeet Ultra](https://huggingface.co/moondream/parakeet-ultra) by Moondream, based on NVIDIA's Parakeet TDT 0.6B V3 | [CC-BY-4.0](https://creativecommons.org/licenses/by/4.0/) | Transcription (default engine) |
| [Parakeet TDT 0.6B V3](https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3) | NVIDIA; int8 ONNX conversion by the [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) project | [CC-BY-4.0](https://creativecommons.org/licenses/by/4.0/) | Transcription (sherpa engine) |
| [Speaker diarization, Core ML](https://huggingface.co/FluidInference/speaker-diarization-coreml) | FluidInference, from [community-1](https://huggingface.co/pyannote/speaker-diarization-community-1) by pyannote | CC-BY-4.0, with the scope described in the model card | Telling participants apart |
| [Silero VAD](https://github.com/snakers4/silero-vad) | Silero Team | MIT | Detecting speech |
| [STT PT FastConformer Hybrid Large PC](https://huggingface.co/nvidia/stt_pt_fastconformer_hybrid_large_pc) | NVIDIA; ONNX conversion by sherpa-onnx | [CC-BY-NC-4.0](https://creativecommons.org/licenses/by-nc/4.0/) (**non-commercial**) | Optional Portuguese fallback, only with `npm run models:download -- --pt-fallback` |

The models are used unmodified by Marola; the conversions above were made by the authors listed.

## Libraries

- [FluidAudio](https://github.com/FluidInference/FluidAudio), Apache-2.0
- [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx), Apache-2.0, with [ONNX Runtime](https://github.com/microsoft/onnxruntime), MIT
- [Electron](https://github.com/electron/electron), MIT, which includes [Chromium](https://www.chromium.org/) and Node.js
- [React](https://github.com/facebook/react), [Zod](https://github.com/colinhacks/zod), [Tailwind CSS](https://github.com/tailwindlabs/tailwindcss) and the [MCP TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk), MIT
- [Anthropic TypeScript SDK](https://github.com/anthropics/anthropic-sdk-typescript), Apache-2.0
- [Lucide](https://github.com/lucide-icons/lucide), ISC

## Fonts

- [Manrope](https://github.com/sharanda/manrope) and [Sora](https://github.com/sora-xor/sora-font), SIL Open Font License 1.1

## Trademarks

Granola, Claude, ChatGPT, Codex, Google Meet, Microsoft Teams, Zoom and macOS are trademarks of their owners. Marola is an independent project, not affiliated with, endorsed or sponsored by any of them.
