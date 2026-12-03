import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EVENTS, HOOK, STATUS, edit, redact } from "../scripts/settings.mjs";

const ours = { hooks: [{ type: "command", command: HOOK, timeout: 3 }] };
const foreign = { matcher: "Bash", hooks: [{ type: "command", command: "lint" }] };

test("install adds our hook to every event and our status line", () => {
  const r = edit({ model: "opus" }, "install");
  assert.ok("settings" in r);
  assert.deepEqual(Object.keys(r.settings.hooks).sort(), [...EVENTS].sort());
  for (const e of EVENTS) assert.deepEqual(r.settings.hooks[e], [ours]);
  assert.deepEqual(r.settings.statusLine, { type: "command", command: STATUS });
  assert.equal(r.settings.model, "opus");
});

test("installing twice changes nothing more", () => {
  const once = edit({}, "install") as any, twice = edit(once.settings, "install") as any;
  assert.deepEqual(twice.settings, once.settings);
});

test("other hooks are left alone, and uninstall restores the original", () => {
  const before = { hooks: { Stop: [foreign], PreToolUse: [foreign] }, env: { A: "1" } };
  const installed = edit(before, "install") as any;
  assert.deepEqual(installed.settings.hooks.Stop, [foreign, ours]);
  assert.deepEqual(installed.settings.hooks.PreToolUse, [foreign]);
  assert.deepEqual((edit(installed.settings, "uninstall") as any).settings, before);
  assert.deepEqual(before.hooks.Stop, [foreign], "input is not modified");
});

test("uninstall drops the hooks key only when nothing else is left", () => {
  assert.deepEqual((edit((edit({}, "install") as any).settings, "uninstall") as any).settings, {});
  assert.deepEqual((edit({ theme: "dark" }, "uninstall") as any).settings, { theme: "dark" });
});

test("someone else's status line is never replaced or removed", () => {
  const theirs = { statusLine: { type: "command", command: "mine.sh" } };
  assert.ok("error" in edit(theirs, "install"));
  assert.deepEqual((edit(theirs, "uninstall") as any).settings, theirs);
  assert.ok("settings" in edit({ statusLine: { type: "command", command: STATUS } }, "install"));
});

test("env values are hidden in what is shown, keys kept", () => {
  const s = { env: { TOKEN: "secret", B: "2" }, model: "opus" };
  assert.deepEqual(redact(s), { env: { TOKEN: "(hidden)", B: "(hidden)" }, model: "opus" });
  assert.equal(s.env.TOKEN, "secret");
  assert.deepEqual(redact({ model: "opus" }), { model: "opus" });
});

test("setup installs through a symlink, skips when nothing changes, and uninstalls", () => {
  const home = mkdtempSync(join(tmpdir(), "setup-home-")), claude = join(home, ".claude"), real = join(home, "dotfiles.json");
  mkdirSync(claude);
  const original = { hooks: { Stop: [foreign] }, theme: "dark" };
  writeFileSync(real, JSON.stringify(original));
  symlinkSync(real, join(claude, "settings.json"));
  const run = (...args: string[]) => spawnSync(process.execPath, ["scripts/setup.mjs", ...args], { env: { ...process.env, HOME: home }, encoding: "utf8" });
  const backups = () => readdirSync(home).filter((n) => n.includes(".agents-backup-")).length;

  assert.equal(run("install", "--yes").status, 0);
  assert.ok(lstatSync(join(claude, "settings.json")).isSymbolicLink());
  const installed = JSON.parse(readFileSync(real, "utf8"));
  assert.deepEqual(installed.hooks.Stop, [foreign, ours]);
  assert.ok(existsSync(join(home, ".streamdeck-agents", "hook.sh")));
  assert.equal(backups(), 1);

  const again = run("install");
  assert.equal(again.status, 0);
  assert.match(again.stdout, /already matches/);
  assert.doesNotMatch(again.stdout, /Apply this change/);
  assert.equal(backups(), 1);

  assert.equal(run("uninstall", "--yes").status, 0);
  assert.deepEqual(JSON.parse(readFileSync(real, "utf8")), original);
  assert.ok(!existsSync(join(home, ".streamdeck-agents", "hook.sh")));
});
