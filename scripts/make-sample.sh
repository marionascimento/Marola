#!/usr/bin/env bash
# Generates a synthetic meeting with the macOS voices, from scripts/sample-<language>.txt ("Voice|line"
# format, one line of dialogue per line).
# Output: samples/meeting-<language>.wav (16 kHz mono) and samples/meeting-<language>.txt (WER reference).
# It is only a baseline: synthetic voices are much easier than a real meeting.
# Usage: scripts/make-sample.sh en|ptbr
set -euo pipefail

SAMPLE="${1:-}"
case "$SAMPLE" in
  en) LOCALE=en_US ;;
  ptbr) LOCALE=pt_BR ;;
  *) echo "Usage: scripts/make-sample.sh en|ptbr" >&2; exit 2 ;;
esac

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SRC="$ROOT/scripts/sample-$SAMPLE.txt"
OUT="$ROOT/samples/meeting-$SAMPLE"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
mkdir -p "$ROOT/samples"

# macOS shows some voices with the language in the system's language ("Eddy (English (US))"): find the
# full name from the short one and the locale.
VOICES="$(say -v '?' | sed -nE "s/^(.*[^ ]) +$LOCALE +#.*/\1/p")"
full_voice() {
  grep -m1 -E "^$1( \(|$)" <<< "$VOICES" || { echo "Voice not installed: $1 ($LOCALE)" >&2; return 1; }
}

ffmpeg -nostdin -loglevel error -f lavfi -i anullsrc=r=16000:cl=mono -t 0.8 -c:a pcm_s16le "$TMP/pause.wav"

i=0
while IFS='|' read -r name line; do
  [ -z "$name" ] && continue
  i=$((i + 1))
  voice="$(full_voice "$name")"
  say -v "$voice" -o "$TMP/$i.aiff" "$line"
  ffmpeg -nostdin -loglevel error -i "$TMP/$i.aiff" -ar 16000 -ac 1 -c:a pcm_s16le "$TMP/$i.wav"
  printf "file '%s'\nfile '%s'\n" "$TMP/$i.wav" "$TMP/pause.wav" >> "$TMP/list.txt"
  echo "$line" >> "$TMP/reference.txt"
done < "$SRC"

ffmpeg -nostdin -loglevel error -y -f concat -safe 0 -i "$TMP/list.txt" -c:a pcm_s16le "$OUT.wav"
cp "$TMP/reference.txt" "$OUT.txt"
echo "Created: $OUT.wav ($i lines) and $OUT.txt"
