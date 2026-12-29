#!/usr/bin/env bash
# Stands in for marola-calendar in the end-to-end tests (scripts/e2e-live.mjs): access granted, with a
# daily that started 5 minutes ago and three guests besides the owner (in the "Architecture" account, the
# name of the folder the test creates), a declined "Following:" meeting that started later and must not
# take the call, and an "Architecture review" at the same time, started before the recording, to be picked
# from the menu.
set -euo pipefail
case "${1:-}" in
  status | request)
    echo '{"status":"authorized"}'
    ;;
  events)
    now=$(($(date +%s) * 1000))
    cat <<JSON
{"events":[{"id":"daily@$now","title":"Team daily","start":$((now - 300000)),"end":$((now + 1500000)),"calendar":"Work","account":"Architecture","callLink":"https://teams.microsoft.com/l/meetup-join/test","attendees":[{"name":"Ana Souza","email":"ana@acme.example","me":true},{"name":"Eddy","email":"eddy@acme.example","me":false},{"name":"Flo","email":"flo@acme.example","me":false},{"name":"Reed","email":"reed@acme.example","me":false}]},{"id":"following@$now","title":"Following: Another team's daily","start":$((now - 60000)),"end":$((now + 1500000)),"calendar":"Work","callLink":null,"declined":true,"attendees":[{"name":"Ana Souza","email":"ana@acme.example","me":true},{"name":"Lima, Bruno","email":"bruno@acme.example","me":false}]},{"id":"review@$now","title":"Architecture review","start":$((now - 1200000)),"end":$((now + 2400000)),"calendar":"Calendar","account":"Globex","callLink":null,"attendees":[{"name":"Ana Souza","email":"ana@globex.example","me":true},{"name":"Carla Dias","email":"carla@globex.example","me":false},{"name":"Diego Rocha","email":"diego@globex.example","me":false}]}]}
JSON
    ;;
  *)
    echo "marola-calendar: usage: status | request | events FROM TO" >&2
    exit 1
    ;;
esac
