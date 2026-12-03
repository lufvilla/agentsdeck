# AgentsDeck

**Six Claude agents running. One needs you. Press the glowing key.**

Keep track of all your Claude Code sessions from your Stream Deck, without checking tab after tab.

<p align="center">
  <img src="images/streamdeck_photo.png" width="420" alt="Stream Deck + showing two Claude Code sessions on its keys and quota graphs on its touchscreen">
</p>

- **Know when you're needed:** a key flashes when a session is waiting for you or has failed.
- **Jump to a session's terminal** with one key.
- **Open or resume projects** from the deck.
- **Watch your quota** for the 5-hour and 7-day windows, with a forecast of whether it will last.

AgentsDeck is a plugin for the Stream Deck +. It is a personal project at an early stage (0.1.0).

## Demo

No Stream Deck? **[Try the live demo](https://lufvilla.github.io/agentsdeck/)**, or download [`demo/index.html`](demo/index.html) and open it in a browser. It runs the plugin's real drawing, picker and quota code with simulated sessions. `npm run demo` rebuilds it.

## Requirements

- A **Stream Deck +** and the Stream Deck app 7.1 or later.
- **macOS**. The status line text in Claude Code needs `/usr/bin/jq`; check with `ls /usr/bin/jq`.
- **Claude Code** and **[Ghostty](https://ghostty.org)**, the only supported terminal, in a recent version with AppleScript support.
- **Git, Node and npm** to install it.
- Your projects in **`~/projects`**, if you want to open them from the deck.

## Installation

1. Download and build the plugin. Keep the folder somewhere permanent, because Stream Deck loads the plugin from it:

   ```sh
   git clone https://github.com/lufvilla/agentsdeck.git
   cd agentsdeck
   npm ci
   npm run build
   npx streamdeck link com.lufvilla.agents.sdPlugin
   ```

2. Connect Claude Code. You'll see the changes to `~/.claude/settings.json` before accepting them, and a backup is saved:

   ```sh
   npm run setup
   ```

   If you already have your own status line, setup stops without changing anything.

3. If Stream Deck hasn't loaded the plugin, restart the app. Accept the **Agents** profile when it's offered.

4. Open a new Claude Code session in Ghostty and send a message. The first time you jump to a session, macOS asks for permission to control Ghostty: allow it.

## Keys

![The same layout in the Stream Deck app, with two finished sessions in green](images/streamdeck_app.png)

Each session has its own key and keeps it until the session ends.

| Color | Label | Meaning |
|---|---|---|
| 🟡 Yellow, flashing | Needs you | Waiting for your answer or a permission |
| 🔴 Red, flashing | Failed | Ended with an error. Stops flashing once you open it |
| 🟢 Green | Done | Finished, and you haven't looked yet |
| 🔵 Blue | Working | Working |
| 🔵 Blue | Tasks | Finished its turn, but background tasks are still running |
| ⚫ Gray | Idle | Nothing pending |

Below the name you can see how long it has been in that state. The number in the corner counts running subagents and tasks.

**Press a session** to go to its terminal.

**Press an empty key** to choose from your 7 most recently modified projects:

- Tap to open a new Claude session.
- Hold for 0.6 s or more and release to resume the last conversation.
- The last key cancels. The picker also closes after 10 seconds.

## Dials

| Dial | Shows | Turn | Push |
|---|---|---|---|
| 1 | Session overview | Select a session to see its model, cost and context | Jump to the selected session, or the most urgent one |
| 2 | 5-hour quota | – | Switch between graph and details |
| 3 | 7-day quota | – | Switch between graph and details |
| 4 | Page, and alerts on other pages | Change page | Return to the first page |

Tapping the touchscreen does the same as pushing, except on dial 1, where it clears the selection.

In the quota graph, the solid line is what you've used and the dashed line is the forecast. If you had hit a limit and it resets, the screen flashes **Limit reset**: push the dial to dismiss it.

Dial 4 says "Cursor: Not set up" because Cursor isn't supported yet.

## Privacy

The plugin keeps its data on your Mac. Claude Code sends it events over a private local socket that other accounts on your Mac can't reach, protected by a token. The plugin discards your prompts, commands and replies. In `~/.streamdeck-agents` it stores only its scripts, the token, a setup marker, up to 14 days of quota history and which reset alerts you dismissed.

## Troubleshooting

| Problem | Try this |
|---|---|
| A session doesn't appear | Check that it's still open and interactive |
| States don't update correctly | Open a new session: those started before installation don't report everything |
| "No reading yet" for quota | Send a message in Claude Code |
| Quota says "Read … ago" or "… old" | The reading is stale. It updates with your next message |
| Alert when pressing a session | Check that it's in Ghostty and that Stream Deck may control it, under System Settings → Privacy & Security → Automation |
| Alert when pressing an empty key | Check that `~/projects` exists and contains folders |
| "Hook listener is off" | The listener couldn't start, usually because another copy of the plugin is running. Run `npx streamdeck restart com.lufvilla.agents` |
| The profile didn't appear | Add the **Agent** (keys) and **Agent dial** (dials) actions by hand |

## Updating

From the plugin folder:

```sh
git pull
npm ci
npm run build
npm run setup
npx streamdeck restart com.lufvilla.agents
```

## Uninstalling

```sh
npm run uninstall-hooks
npx streamdeck unlink com.lufvilla.agents
```

This removes only what the plugin added to your Claude Code settings, and its scripts. To remove the quota history and token too, delete `~/.streamdeck-agents`.

---

Want to change it? Read [how it works](docs/HOW_IT_WORKS.md), [the development guide](docs/DEVELOPMENT.md) and [what's left to do](TODO.md).

Licensed under the [MIT License](LICENSE).
