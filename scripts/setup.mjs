// usage: setup.mjs install|uninstall [--dry-run] [--yes]   Edits only our own entries in ~/.claude/settings.json.
import {
  readFileSync,
  writeFileSync,
  copyFileSync,
  mkdirSync,
  chmodSync,
  existsSync,
  realpathSync,
  renameSync,
  rmSync,
  mkdtempSync,
  statSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { createInterface } from "node:readline/promises";
const [mode, ...flags] = process.argv.slice(2),
  dry = flags.includes("--dry-run"),
  HOME = join(homedir(), ".streamdeck-agents");
if (mode !== "install" && mode !== "uninstall") {
  console.error("usage: setup.mjs install|uninstall [--dry-run] [--yes]");
  process.exit(2);
}
const link = join(homedir(), ".claude", "settings.json"),
  file = existsSync(link) ? realpathSync(link) : link;
const before = existsSync(file) ? readFileSync(file, "utf8") : "{}\n",
  s = JSON.parse(before);
const HOOK = '"$HOME/.streamdeck-agents/hook.sh"',
  STATUS = '"$HOME/.streamdeck-agents/statusline.sh"';
const EVENTS = [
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
for (const e of Object.keys(s.hooks ?? {})) {
  // remove ours first, so install is repeatable
  s.hooks[e] = s.hooks[e]
    .map((g) => ({ ...g, hooks: (g.hooks ?? []).filter((h) => h.command !== HOOK) }))
    .filter((g) => g.hooks.length);
  if (!s.hooks[e].length) delete s.hooks[e];
}
if (mode === "uninstall" && s.hooks && !Object.keys(s.hooks).length) delete s.hooks;
if (mode === "install") {
  if (s.statusLine && s.statusLine.command !== STATUS) {
    console.error("You already have a status line. Not replacing it.");
    process.exit(1);
  }
  s.hooks ??= {};
  for (const e of EVENTS)
    (s.hooks[e] ??= []).push({ hooks: [{ type: "command", command: HOOK, timeout: 3 }] });
  s.statusLine = { type: "command", command: STATUS };
} else if (s.statusLine?.command === STATUS) delete s.statusLine;
const after = JSON.stringify(s, null, 2) + "\n";
if (JSON.stringify(JSON.parse(before)) === JSON.stringify(s)) console.log("settings.json already matches.");
else {
  const d = mkdtempSync(join(tmpdir(), "agents-"));
  // Only changed lines, and no env values: people paste this output into issues.
  const shown = (v) =>
    JSON.stringify(v.env ? { ...v, env: Object.fromEntries(Object.keys(v.env).map((k) => [k, "(hidden)"])) } : v, null, 2) + "\n";
  writeFileSync(join(d, "a"), shown(JSON.parse(before)), { mode: 0o600 });
  writeFileSync(join(d, "b"), shown(s), { mode: 0o600 });
  console.log(
    spawnSync(
      "/usr/bin/diff",
      ["-U0", "-L", "settings.json (now)", "-L", "settings.json (new)", join(d, "a"), join(d, "b")],
      { encoding: "utf8" },
    ).stdout,
  );
  rmSync(d, { recursive: true });
}
if (dry) {
  console.log("Dry run: nothing changed.");
  process.exit(0);
}
if (!flags.includes("--yes")) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const a = await rl.question("Apply this change? [y/N] ");
  rl.close();
  if (!/^y(es)?$/i.test(a.trim())) {
    console.log("Nothing changed.");
    process.exit(1);
  }
}
mkdirSync(HOME, { recursive: true, mode: 0o700 });
if (mode === "install")
  for (const f of ["hook.sh", "statusline.sh"]) {
    copyFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "bridge", f), join(HOME, f));
    chmodSync(join(HOME, f), 0o700);
  }
const md = existsSync(file) ? statSync(file).mode & 0o777 : 0o600;
if (existsSync(file)) {
  const b = `${file}.agents-backup-${new Date().toISOString().replace(/[:.]/g, "-")}`;
  copyFileSync(file, b);
  console.log("Backup:", b);
}
// Write beside it and rename, so a crash never leaves a truncated file.
const tmp = `${file}.agents-${process.pid}.tmp`;
writeFileSync(tmp, after, { mode: md });
renameSync(tmp, file);
if (mode === "uninstall")
  for (const f of ["hook.sh", "statusline.sh"]) rmSync(join(HOME, f), { force: true });
console.log(
  mode === "install"
    ? "Installed. New Claude sessions will report to the deck."
    : "Removed our entries. Quota history and token remain in ~/.streamdeck-agents.",
);
