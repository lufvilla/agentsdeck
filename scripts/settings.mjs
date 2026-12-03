// What setup changes in ~/.claude/settings.json, as pure functions: no files, no prompts.
export const HOOK = '"$HOME/.streamdeck-agents/hook.sh"';
export const STATUS = '"$HOME/.streamdeck-agents/statusline.sh"';
export const EVENTS = [
  "SessionStart",
  "SessionEnd",
  "UserPromptSubmit",
  "PermissionRequest",
  "Notification",
  "Stop",
  "StopFailure",
  "SubagentStart",
  "SubagentStop",
];

/**
 * Returns the settings with our entries installed or removed. Other hooks and settings are kept,
 * and someone else's status line is never replaced.
 * @param {any} settings
 * @param {"install" | "uninstall"} mode
 * @returns {{ settings: any } | { error: string }}
 */
export function edit(settings, mode) {
  const s = structuredClone(settings);
  for (const e of Object.keys(s.hooks ?? {})) {
    // remove ours first, so install is repeatable
    s.hooks[e] = s.hooks[e]
      .map((g) => ({ ...g, hooks: (g.hooks ?? []).filter((h) => h.command !== HOOK) }))
      .filter((g) => g.hooks.length);
    if (!s.hooks[e].length) delete s.hooks[e];
  }
  if (mode === "uninstall") {
    if (s.hooks && !Object.keys(s.hooks).length) delete s.hooks;
    if (s.statusLine?.command === STATUS) delete s.statusLine;
    return { settings: s };
  }
  if (s.statusLine && s.statusLine.command !== STATUS) return { error: "You already have a status line. Not replacing it." };
  s.hooks ??= {};
  for (const e of EVENTS) (s.hooks[e] ??= []).push({ hooks: [{ type: "command", command: HOOK, timeout: 3 }] });
  s.statusLine = { type: "command", command: STATUS };
  return { settings: s };
}

/** The settings as safe to show: env values hidden, because people paste setup output into issues. */
export function redact(settings) {
  return settings.env ? { ...settings, env: Object.fromEntries(Object.keys(settings.env).map((k) => [k, "(hidden)"])) } : settings;
}
