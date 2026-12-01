# How it works

Showing whether an agent needs you sounds like reading one variable. There isn't one. AgentsDeck pieces the answer together from three sources, each of which is incomplete on its own.

## Three witnesses

- **Session files** in `~/.claude/sessions` say whether a session is busy, waiting or idle. They don't say how the last turn ended.
- **Hooks** report how a turn ended and which subagents and tasks are running. They don't report everything.
- **The status line** knows the model, context, cost and quota. It knows nothing about turns.

The plugin reads the session files every 500 ms, and whenever a hook or status line reading arrives.

## Esc makes no sound

Interrupt Claude with Esc and no hook fires. If the deck trusted hooks alone, that key would say "Working" until the next turn. So the session file decides between busy, waiting and idle, and hooks only add what it can't know. If the file's status isn't one we recognize, the deck falls back to hooks.

Esc also ends foreground subagents without a hook, so their count is cleared when the session goes idle.

## `/clear` changes who you are

A session id looks like the natural identity for a key, but `/clear` replaces it, and your session would move to another key under your finger. AgentsDeck identifies a session by its process id and process start time, which survive `/clear`. A session keeps its key until it ends, and gaps are reused instead of shifting everyone along.

## Done isn't always done

A turn can finish while its background tasks are still running. Those sessions show "Tasks" instead of "Done". Subagents are tracked by id rather than by counting starts and stops, because stop events also arrive for internal helpers that never announced a start.

Files and hooks can also arrive out of order. A "busy" file older than the last stop is ignored, so it can't erase a finished turn.

## Old sessions remember old quota

Each session reports the quota it last saw. An idle session can report 40% after another has reported 50%. Usage only rises within a window, so a lower reading must be stale, and the plugin keeps the higher one. A later reset time means a new window, and then the lower number is accepted.

The forecast follows your recent pace when there is enough of it and your average otherwise. In the first 5% of a window it stays silent, because any answer would be a guess.

## A press should do one thing

Pressing an empty key opens the project picker, and the same keys then launch projects. Without care, releasing the opening press would launch whatever appeared under your finger. The picker only accepts a release whose press also began while it was open.

## Privacy at the parser

Hooks carry prompts, commands and replies. The plugin copies only the fields it needs and drops the rest when parsing, before anything is stored or drawn. [A test](../test/core.test.ts) plants secrets in an event and checks that none come out the other side.

For files, commands and the rest of the architecture, see [DEVELOPMENT.md](DEVELOPMENT.md).
