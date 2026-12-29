#!/usr/bin/env bash
# Stands in for marola-audio-tap in the end-to-end tests (scripts/e2e-*.mjs): plays
# $MAROLA_FAKE_SYSTEM_AUDIO in real time, in the format of the real capturer (float32 mono PCM at 16 kHz on
# stdout, JSON events on stderr). After the file, it sends silence until it is stopped, like the real one
# when nothing is playing: without blocks, the app would take the capturer for stuck and open another. The
# silence is an anullsrc read in real time with the file mixed on top: `apad` would ignore the pace of -re
# and send hours of silence per second.
set -euo pipefail
echo '{"event":"started","permission":"fake"}' >&2
exec ffmpeg -nostdin -loglevel error -re -f lavfi -i anullsrc=r=16000:cl=mono -re -i "$MAROLA_FAKE_SYSTEM_AUDIO" \
  -filter_complex '[1:a]aresample=16000,aformat=sample_fmts=flt:channel_layouts=mono[file];[0:a]aformat=sample_fmts=flt:channel_layouts=mono[silence];[silence][file]amix=inputs=2:duration=first:normalize=0' \
  -f f32le -ac 1 -ar 16000 -
