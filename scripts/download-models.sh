#!/usr/bin/env bash
# Downloads the transcription models to models/ (or $MAROLA_MODELS_DIR): Silero VAD and Parakeet Ultra,
# the default engine. Options:
#   --sherpa       also Parakeet TDT 0.6b v3 (~490 MB), for the sherpa engine
#   --pt-fallback  also a Portuguese-only model (~107 MB), for when Parakeet slips into English. Its
#                  license (CC-BY-NC-4.0) does not allow commercial use.
set -euo pipefail

SHERPA=false
FALLBACK=false
for option in "$@"; do
  case "$option" in
    --sherpa) SHERPA=true ;;
    --pt-fallback) FALLBACK=true ;;
    *) echo "Unknown option: $option" >&2; exit 2 ;;
  esac
done

BASE_URL="https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models"
PARAKEET="sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8"
PT_FALLBACK="sherpa-onnx-nemo-transducer-stt_pt_fastconformer_hybrid_large_pc-int8"

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
MODELS_DIR="${MAROLA_MODELS_DIR:-$ROOT/models}"
mkdir -p "$MODELS_DIR"
cd "$MODELS_DIR"

if [ ! -f silero_vad.onnx ]; then
  echo "Downloading Silero VAD..."
  curl -fL --progress-bar -o silero_vad.onnx.part "$BASE_URL/silero_vad.onnx"
  mv silero_vad.onnx.part silero_vad.onnx
fi

if $SHERPA && [ ! -f "$PARAKEET/tokens.txt" ]; then
  echo "Downloading Parakeet TDT 0.6b v3 int8 (~490 MB)..."
  curl -fL --progress-bar -C - -o "$PARAKEET.tar.bz2" "$BASE_URL/$PARAKEET.tar.bz2"
  echo "Extracting..."
  tar -xjf "$PARAKEET.tar.bz2"
  rm "$PARAKEET.tar.bz2"
fi

if $FALLBACK && [ ! -f "$PT_FALLBACK/tokens.txt" ]; then
  echo "Downloading the Portuguese-only model (~107 MB)..."
  curl -fL --progress-bar -C - -o "$PT_FALLBACK.tar.bz2" "$BASE_URL/$PT_FALLBACK.tar.bz2"
  tar -xjf "$PT_FALLBACK.tar.bz2"
  rm "$PT_FALLBACK.tar.bz2"
fi

# Parakeet Ultra (default engine, ~600 MB): marola-transcriber itself downloads it and compiles it
# for the Neural Engine. With an empty stdin, it reports that it is ready and exits.
ULTRA_HELPER="$ROOT/native/speech/.build/release/marola-transcriber"
if [ -x "$ULTRA_HELPER" ]; then
  echo "Preparing Parakeet Ultra (downloads ~600 MB the first time)..."
  "$ULTRA_HELPER" --models-dir "$MODELS_DIR" < /dev/null > /dev/null
else
  echo "Skipped Parakeet Ultra: run npm run native:build and then this script again."
fi

echo "Models ready in $MODELS_DIR:"
ls "$MODELS_DIR"
