#!/bin/sh
# Forwards a Claude Code hook event to the Stream Deck plugin on this Mac. Never prints, never blocks Claude.
/usr/bin/curl -q -s -o /dev/null --noproxy '*' --connect-timeout 0.3 --max-time 1 -H "@$HOME/.streamdeck-agents/token.header" -H 'Content-Type: application/json' --data-binary @- http://127.0.0.1:47831/hook 2>/dev/null
exit 0
