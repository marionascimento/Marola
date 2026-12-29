#!/usr/bin/env bash
# Stands in for the claude CLI in the end-to-end tests (scripts/e2e-*.mjs), without using any quota, with
# the calls of src/main/ai/claude-code.ts: answers "auth status", the questions (-p with stream-json) and
# the notes (-p with json), always the same ones and in the format of the real CLI. For the notes, it fails
# if the transcript does not bring speech from both channels.
set -euo pipefail
if [ "${1:-}" = "auth" ]; then
  echo '{"loggedIn":true,"email":"ana@acme.example","orgName":"Acme","subscriptionType":"team"}'
  exit 0
fi
prompt=$(cat)
# Questions (stream-json): answers in two pieces, like the real CLI, saying which material it got and
# repeating the question, for the test to check.
if printf '%s\n' "$@" | grep -qx 'stream-json'; then
  material="a meeting"
  if printf '%s' "$prompt" | grep -q '^<meetings>'; then material="all meetings"; fi
  if printf '%s' "$prompt" | grep -q '^<folder '; then material="the meetings in the folder"; fi
  question=$(printf '%s\n' "$prompt" | sed -n 's/^Question: //p' | tail -1)
  answer="Fake answer about $material. Question: $question"
  echo '{"type":"system","subtype":"init"}'
  echo "{\"type\":\"stream_event\",\"event\":{\"type\":\"content_block_delta\",\"delta\":{\"type\":\"text_delta\",\"text\":\"Fake answer \"}}}"
  sleep 1
  echo "{\"type\":\"stream_event\",\"event\":{\"type\":\"content_block_delta\",\"delta\":{\"type\":\"text_delta\",\"text\":\"about $material. Question: $question\"}}}"
  echo "{\"type\":\"result\",\"subtype\":\"success\",\"is_error\":false,\"result\":\"$answer\"}"
  exit 0
fi
# The system channel shows up as "Participants", "Participant 1"... or, once the voices have names (when
# the notes are generated again), with the name of whoever spoke: anyone other than "You".
if ! printf '%s' "$prompt" | grep -q '] You: ' || ! printf '%s\n' "$prompt" | grep '^\[' | grep -vq '] You: '; then
  echo '{"type":"result","subtype":"error_during_execution","is_error":true,"result":"transcript without both channels"}'
  exit 1
fi
lines=$(printf '%s\n' "$prompt" | grep -c '^\[')
# The notes return what came in the prompt (participants, note template and the person's first note), for
# the test to check that everything reached the AI. "people" says it recognized Flo in Participant 2 and
# Eddy without knowing which voice. The action items fall one in each task list (mine, waiting on and to
# sort), and the suggested folder is the first of the ones sent.
participants=$(printf '%s\n' "$prompt" | sed -n 's/^Participants: //p' | head -1)
title=$(printf '%s\n' "$prompt" | sed -n 's/^Meeting title: //p' | head -1)
template=$(printf '%s\n' "$@" | sed -n 's/^Note template: \([^.]*\)\..*/\1/p' | head -1)
note=$(printf '%s\n' "$prompt" | awk '/^Notes the owner took during the meeting:$/ { getline; print; exit }')
mine=""
if [ -n "$note" ]; then mine="{\"text\":\"$note\",\"mine\":true},"; fi
folder=$(printf '%s\n' "$prompt" | awk '/^Owner.s folders/ { getline; sub(/^- /, ""); sub(/:.*/, ""); print; exit }')
folder_json=null
if [ -n "$folder" ]; then folder_json="\"$folder\""; fi
cat <<EOF
{"type":"result","subtype":"success","is_error":false,"result":"","structured_output":{"title":"${title:-Test daily}","summary":"Fake notes generated from $lines lines. Participants given: ${participants:-none}.","sections":[{"heading":"Template ${template:-none}","points":[${mine}{"text":"Point taken from the conversation","mine":false}]}],"decisions":["Review the pull request today"],"actionItems":[{"task":"Review the pull request","owner":"You","due":"today","dueDate":null},{"task":"Prepare the cost summary","owner":"Flo","due":"Wednesday","dueDate":null},{"task":"Update the API documentation","owner":null,"due":null,"dueDate":null}],"people":[{"name":"Flo","label":"Participant 2"},{"name":"Eddy","label":null}],"folder":$folder_json}}
EOF
