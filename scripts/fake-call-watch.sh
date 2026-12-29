#!/usr/bin/env bash
# Stands in for marola-call-watch in the end-to-end tests (scripts/e2e-live.mjs): starts with nobody using
# the microphone and, a few seconds later, Chrome opens it, as in a Teams call in the browser. The macOS
# dictation shows up along with it and has to be ignored.
# When the file $MAROLA_FAKE_CALL_END_FILE shows up, the call ends: nobody uses the microphone anymore.
# Each new line in $MAROLA_FAKE_CALL_SWITCH_FILE (scripts/e2e-call-switch.mjs) is a call switch: Chrome
# releases the microphone and takes it back 1.5 s later.
# With $MAROLA_FAKE_CALL_FILE (scripts/e2e-tray.mjs), Chrome uses the microphone while the file exists:
# creating it starts a call, deleting it ends the call.
# Ends when stdin closes, like the real one.
set -euo pipefail
CHROME='{"apps":[{"bundleId":"com.apple.CoreSpeech","name":"CoreSpeech","pid":2},{"bundleId":"com.google.Chrome","name":"Google Chrome","pid":1}]}'
# stdin closing (the app quit) ends the script, like the real one: cat exits at EOF and the loop checks
# whether it is still alive (the bash 3.2 of macOS does not take `read -t 0.3`).
exec 3<&0
cat <&3 > /dev/null &
STDIN_PID=$!
echo '{"apps":[]}'
if [ -n "${MAROLA_FAKE_CALL_FILE:-}" ]; then
  on=0
  while true; do
    if [ -e "$MAROLA_FAKE_CALL_FILE" ]; then now=1; else now=0; fi
    if [ "$now" != "$on" ]; then
      on=$now
      if [ "$on" = 1 ]; then echo "$CHROME"; else echo '{"apps":[]}'; fi
    fi
    sleep 0.3
    kill -0 "$STDIN_PID" 2> /dev/null || exit 0
  done
fi
sleep "${MAROLA_FAKE_CALL_DELAY:-3}"
echo "$CHROME"
if [ -n "${MAROLA_FAKE_CALL_END_FILE:-}" ] || [ -n "${MAROLA_FAKE_CALL_SWITCH_FILE:-}" ]; then
  switches=0
  while true; do
    if [ -n "${MAROLA_FAKE_CALL_SWITCH_FILE:-}" ] && [ -e "$MAROLA_FAKE_CALL_SWITCH_FILE" ]; then
      lines=$(wc -l < "$MAROLA_FAKE_CALL_SWITCH_FILE" | tr -d ' ')
      while [ "$switches" -lt "$lines" ]; do
        switches=$((switches + 1))
        echo '{"apps":[]}'
        sleep 1.5
        echo "$CHROME"
      done
    fi
    if [ -n "${MAROLA_FAKE_CALL_END_FILE:-}" ] && [ -e "$MAROLA_FAKE_CALL_END_FILE" ]; then
      echo '{"apps":[]}'
      break
    fi
    sleep 0.3
    kill -0 "$STDIN_PID" 2> /dev/null || exit 0
  done
fi
wait "$STDIN_PID"
