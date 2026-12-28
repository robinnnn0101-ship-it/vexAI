#!/bin/sh
# One non-streaming completion against a local vexAI server.
set -eu
curl -sS http://127.0.0.1:8787/v1/chat/completions \
  -H 'content-type: application/json' \
  -d '{"model":"vex-1","messages":[{"role":"user","content":"ping"}]}'
echo
