#!/bin/sh
# Forwards a Claude Code hook event to the Stream Deck plugin on this Mac. Never prints, never blocks Claude.
set -eu
exec 2>/dev/null
trap 'exit 0' EXIT # even a strict-mode abort must exit 0: exit code 2 would block Claude
/usr/bin/curl -q -s -o /dev/null --noproxy '*' --unix-socket "$HOME/.streamdeck-agents/agents.sock" --connect-timeout 0.3 --max-time 1 -H "@$HOME/.streamdeck-agents/token.header" -H 'Content-Type: application/json' --data-binary @- http://127.0.0.1/hook || true
