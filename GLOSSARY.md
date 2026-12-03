# AgentsDeck

A Stream Deck Plus plugin that shows running coding agents and Claude quota on the deck, and jumps to the agent that needs you.

## Agents

**Session**:
One interactive Claude Code process, as Claude Code itself records it.
_Avoid_: Conversation, chat

**Agent**:
A Session as the deck shows it: a name, an Agent state and how long it has been in that state.
_Avoid_: Session (when meaning the deck's view), job, task

**Agent state**:
What an Agent is doing right now: needs you, failed, done, working, background or idle.
_Avoid_: Status

**Turn**:
One prompt and the work Claude does until it stops.

**Provider**:
A source of Agents for one kind of coding tool (Claude now, Cursor later).
_Avoid_: Integration, backend

**Acknowledge**:
Marking an Agent's latest outcome as seen, so it stops asking for attention.
_Avoid_: Dismiss, read

## The deck

**Deck**:
The keys and dials of the Stream Deck Plus, and the rules for what each one shows and does when pressed or turned.
_Avoid_: Board, controller, UI

**Slot**:
A key position an Agent keeps for as long as it runs.
_Avoid_: Cell, button

**Page**:
A group of eight Slots shown on the keys at once.

**Picker**:
The temporary list of projects shown on the keys after pressing an empty key, used to launch a new Agent.
_Avoid_: Launcher, menu

## Quota

**Quota window**:
A rolling usage limit that resets at a known time: five hours or seven days.
_Avoid_: Rate limit, bucket

**Forecast**:
The current usage of a Quota window, with its projected usage at reset and when it would run out.
_Avoid_: Prediction, estimate

**Reset alert**:
The notice that a Quota window you had filled has reset.

## The plugin

**Plugin home**:
The plugin's private folder on the Mac, where it keeps its token, quota history and setup markers.
_Avoid_: Data dir, config folder
