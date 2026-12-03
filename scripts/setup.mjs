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
import { edit, redact } from "./settings.mjs";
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
const result = edit(s, mode);
if ("error" in result) {
  console.error(result.error);
  process.exit(1);
}
const next = result.settings;
const after = JSON.stringify(next, null, 2) + "\n";
const same = JSON.stringify(s) === JSON.stringify(next);
if (same) console.log("settings.json already matches.");
else {
  const d = mkdtempSync(join(tmpdir(), "agents-"));
  // Only changed lines, and no env values.
  const shown = (v) => JSON.stringify(redact(v), null, 2) + "\n";
  writeFileSync(join(d, "a"), shown(s), { mode: 0o600 });
  writeFileSync(join(d, "b"), shown(next), { mode: 0o600 });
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
const BRIDGE = ["hook.sh", "statusline.sh"];
function syncScripts() {
  mkdirSync(HOME, { recursive: true, mode: 0o700 });
  for (const f of BRIDGE) {
    if (mode === "uninstall") rmSync(join(HOME, f), { force: true });
    else {
      copyFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "bridge", f), join(HOME, f));
      chmodSync(join(HOME, f), 0o700);
    }
  }
}
// Nothing to change in settings.json: keep the scripts current, but don't ask, back up or rewrite.
if (same) {
  syncScripts();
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
if (mode === "install") syncScripts();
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
if (mode === "uninstall") syncScripts();
console.log(
  mode === "install"
    ? "Installed. New Claude sessions will report to the deck."
    : "Removed our entries. Quota history and token remain in ~/.streamdeck-agents.",
);
