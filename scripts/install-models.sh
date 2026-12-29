#!/usr/bin/env bash
# Installs the models where the packaged Marola looks for them:
# ~/Library/Application Support/Marola/models. Downloads what is missing to models/ (same options as
# download-models.sh) and copies it as an APFS clone, which takes no extra space.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TARGET="$HOME/Library/Application Support/Marola/models"

MAROLA_MODELS_DIR="$ROOT/models" bash "$ROOT/scripts/download-models.sh" "$@"
mkdir -p "$TARGET"
cp -cR "$ROOT/models/." "$TARGET/"
echo "Models copied from models/ to $TARGET"
