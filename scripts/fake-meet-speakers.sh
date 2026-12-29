#!/usr/bin/env bash
# Stands in for marola-meet-speakers in the end-to-end tests (scripts/e2e-live.mjs): a Meet call with Eddy
# and Flo, Eddy speaking for the first seconds; then the Meet tab is no longer in front. This way
# Participant 1 gets the name from Meet and Participant 2 is left for the AI to recognize.
# Each new line in $MAROLA_FAKE_CALL_SWITCH_FILE (scripts/e2e-call-switch.mjs) after it opens is the screen
# of the call the person went to (a line of marola-meet-speakers, or "-" for none), 0.8 s later, with the
# microphone already released (scripts/fake-call-watch.sh).
# Each line in $MAROLA_FAKE_MEET_FILE (scripts/e2e-mic-mute.mjs), including the ones from before it opened,
# is printed as is, as soon as it shows up: the microphone button of the call ({"event":"mic",...}).
# Ends when stdin closes, like the real one.
set -euo pipefail
SWITCH="${MAROLA_FAKE_CALL_SWITCH_FILE:-}"
LINES="${MAROLA_FAKE_MEET_FILE:-}"
trap 'kill $(jobs -p) 2> /dev/null || true' EXIT
seen=0
if [ -n "$SWITCH" ] && [ -e "$SWITCH" ]; then seen=$(wc -l < "$SWITCH" | tr -d ' '); fi
echo '{"event":"meet","title":"Meet - abc-defg-hij","url":"https://meet.google.com/abc-defg-hij","participants":[{"name":"Eddy","speaking":true},{"name":"Flo","speaking":false}]}'
if [ -n "$SWITCH" ]; then
  (
    while true; do
      lines=0
      if [ -e "$SWITCH" ]; then lines=$(wc -l < "$SWITCH" | tr -d ' '); fi
      while [ "$seen" -lt "$lines" ]; do
        seen=$((seen + 1))
        line=$(sed -n "${seen}p" "$SWITCH")
        sleep 0.8
        if [ "$line" != "-" ]; then echo "$line"; fi
      done
      sleep 0.3
    done
  ) &
fi
if [ -n "$LINES" ]; then
  (
    sent=0
    while true; do
      total=0
      if [ -e "$LINES" ]; then total=$(wc -l < "$LINES" | tr -d ' '); fi
      while [ "$sent" -lt "$total" ]; do
        sent=$((sent + 1))
        sed -n "${sent}p" "$LINES"
      done
      sleep 0.1
    done
  ) &
fi
sleep "${MAROLA_FAKE_MEET_SECONDS:-8}"
echo '{"event":"meet-gone"}'
cat > /dev/null
