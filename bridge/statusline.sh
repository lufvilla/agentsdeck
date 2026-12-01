#!/bin/sh
# Forwards status line data to the Stream Deck plugin, then prints model, context and quota.
set -eu
exec 2>/dev/null
trap 'exit 0' EXIT # even a strict-mode abort must exit 0, or Claude hides the status line
in=$(cat)
# Runs in a subshell, so a failure here never stops the text below.
(printf %s "$in" | /usr/bin/curl -q -s -o /dev/null --noproxy '*' --unix-socket "$HOME/.streamdeck-agents/agents.sock" --connect-timeout 0.3 --max-time 1 -H "@$HOME/.streamdeck-agents/token.header" -H 'Content-Type: application/json' --data-binary @- http://127.0.0.1/status) || true
printf %s "$in" | /usr/bin/jq -r '[.model.display_name, (.context_window.used_percentage|if . then "ctx \(round)%" else empty end), (.rate_limits.five_hour.used_percentage|if . then "5h \(round)%" else empty end), (.rate_limits.seven_day.used_percentage|if . then "7d \(round)%" else empty end)] | map(select(.)) | join("  ")' || true
