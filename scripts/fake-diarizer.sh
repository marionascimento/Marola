#!/usr/bin/env bash
# Stands in for marola-diarizer in the end-to-end tests (scripts/e2e-live.mjs): checks that the WAV of the
# system audio was written with at least 10 s and returns two speakers, one until 11 s and the other
# after that, in the format of the real diarizer.
set -euo pipefail
wav="$1"
bytes=$(stat -f %z "$wav")
if [ "$bytes" -lt $((44 + 16000 * 2 * 10)) ]; then
  echo "marola-diarizer: WAV too short ($bytes bytes)" >&2
  exit 1
fi
echo '{"speakers":2,"segments":[{"speaker":"S9","start":0,"end":11},{"speaker":"S4","start":11,"end":120}]}'
