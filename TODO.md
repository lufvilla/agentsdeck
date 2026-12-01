# TODO

What already exists is described in [README.md](README.md) and [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).

## Planned in the code

There is a place reserved for these, but they aren't implemented.

- [ ] **Cursor as a provider.** The `"cursor"` type and the `Provider` interface exist; dial 4 shows "Not set up".
- [ ] **Multiple accounts.** `Agent.account` exists but is always `"default"`. Turning dials 2 and 3 is reserved for switching accounts. Quota doesn't distinguish accounts yet either.

## Possible bugs

Found by reading the code; none reproduced yet.

- [ ] **Ghost sessions.** `refresh` only checks that the pid exists. If an old session file remains and macOS reuses the pid, a nonexistent session appears. Compare with `procStart`. (`src/plugin.ts`)
- [ ] **Marked as seen even if the jump fails.** `jump` acknowledges before focusing; if Ghostty fails, the alert is lost. (`src/plugin.ts`)
- [ ] **A `done` can be lost.** Jumping to a `background` session acknowledges it; if its tasks end through `SubagentStop`, it goes straight to `idle`. (`src/claude.ts`)
- [ ] **A dismissed reset alert comes back** if the plugin restarts within 2 hours: the dismissal is only in memory. (`src/quota.ts`)
- [ ] **The overview omits `idle`** when all five groups have sessions: it shows four rows. (`src/render.ts`)
- [ ] **The listener doesn't retry** if the port is in use at startup. (`src/plugin.ts`)
- [ ] **The profile is offered only once per start**, after 3 s. A deck connected later doesn't get it. (`src/plugin.ts`)
- [ ] **`history.json` is barely validated:** any array is accepted. An invalid item may break drawing. (`src/plugin.ts`)

## Compatibility

- [ ] `/usr/bin/jq` isn't included in every macOS version the manifest allows (12+). Raise the minimum or drop the dependency.
- [ ] `setup` and the plugin assume `~/.claude`; `CLAUDE_CONFIG_DIR` isn't supported.
- [ ] Document the minimum Ghostty version (not verified yet).

## Tests and tooling

- [ ] Add a `tsconfig.json` and a `typecheck` script. TypeScript is installed, but nothing runs it.
- [ ] Test `setup.mjs`: install, repeat, uninstall, and leave other hooks alone.
- [ ] Test `render.ts`, `ghostty.ts` and `plugin.ts`, which have no tests. `plugin.ts` mixes logic with side effects on import, so they need separating.
- [ ] Add scripts for `link`, `restart`, `validate` and `pack`.
- [ ] The build doesn't regenerate an existing profile, so its version doesn't follow `package.json`.
- [ ] Follow the README from scratch on a clean machine.

## Cleanup

- [ ] Remove or use what is read but unused: `effort`, `notification` and `agentType`.
- [ ] Decide what to do with `spike/`. **Before deleting it**, review `ProfilesV3-backup-20261130-210436`: git ignores it, so it can't be recovered from the repository.
- [ ] Delete `~/.streamdeck-agents/profile-offered`, unused by the current code.
- [ ] Clean up old `settings.json` backups: `setup` creates one per run.

## Ideas

Suggestions, not decided.

- [ ] Configurable projects folder (currently `~/projects`).
- [ ] Page the picker beyond 7 projects.
- [ ] Support other terminals.
- [ ] Support other Stream Deck models (keys assume 4 columns).
