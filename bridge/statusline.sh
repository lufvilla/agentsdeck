#!/bin/sh
# Forwards status line data to the Stream Deck plugin, then prints model, context and quota.
in=$(cat)
printf %s "$in" | /usr/bin/curl -q -s -o /dev/null --noproxy '*' --connect-timeout 0.3 --max-time 1 -H "@$HOME/.streamdeck-agents/token.header" -H 'Content-Type: application/json' --data-binary @- http://127.0.0.1:47831/status 2>/dev/null
printf %s "$in" | /usr/bin/jq -r '[.model.display_name, (.context_window.used_percentage|if . then "ctx \(round)%" else empty end), (.rate_limits.five_hour.used_percentage|if . then "5h \(round)%" else empty end), (.rate_limits.seven_day.used_percentage|if . then "7d \(round)%" else empty end)] | map(select(.)) | join("  ")' 2>/dev/null
exit 0
