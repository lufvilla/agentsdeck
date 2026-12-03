import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PluginHome } from "../src/home.ts";

const fresh = () => join(mkdtempSync(join(tmpdir(), "home-")), "agents");

test("the folder is private and the old profile-offered marker is removed", () => {
  const dir = fresh();
  new PluginHome(dir);
  assert.equal(statSync(dir).mode & 0o777, 0o700);
  writeFileSync(join(dir, "profile-offered"), "1");
  const home = new PluginHome(dir);
  assert.ok(!existsSync(join(dir, "profile-offered")));
  assert.equal(home.socket, join(dir, "agents.sock"));
});

test("the token is created once, private, and kept", () => {
  const dir = fresh(), t = new PluginHome(dir).token();
  assert.match(t, /^[0-9a-f]{64}$/);
  assert.equal(statSync(join(dir, "token.header")).mode & 0o777, 0o600);
  assert.equal(readFileSync(join(dir, "token.header"), "utf8"), `X-Agents-Token: ${t}\n`);
  assert.equal(new PluginHome(dir).token(), t);
  writeFileSync(join(dir, "token.header"), "junk");
  assert.notEqual(new PluginHome(dir).token(), t);
});

test("the profile marker is remembered", () => {
  const dir = fresh();
  assert.equal(new PluginHome(dir).profileInstalled, false);
  new PluginHome(dir).markProfileInstalled();
  assert.equal(new PluginHome(dir).profileInstalled, true);
});

test("quota state round-trips through quota.json", () => {
  const dir = fresh(), store = new PluginHome(dir).quotaStore();
  assert.deepEqual(store.load(), { samples: [], dismissed: {} });
  const state = { samples: [{ t: 1, five: { used: 2, resetsAt: 3 } }], dismissed: { five: 3 } };
  store.save(state);
  assert.equal(statSync(join(dir, "quota.json")).mode & 0o777, 0o600);
  assert.deepEqual(new PluginHome(dir).quotaStore().load(), state);
});

test("history.json is migrated once, then removed", () => {
  const dir = fresh();
  new PluginHome(dir);
  writeFileSync(join(dir, "history.json"), JSON.stringify([{ t: 1, seven: { used: 5, resetsAt: 9 } }]));
  const loaded = new PluginHome(dir).quotaStore().load();
  assert.deepEqual(loaded, { samples: [{ t: 1, seven: { used: 5, resetsAt: 9 } }], dismissed: {} });
  assert.ok(!existsSync(join(dir, "history.json")));
  assert.ok(existsSync(join(dir, "quota.json")));
});

test("invalid samples and dismissals are dropped, valid ones kept", () => {
  const dir = fresh();
  new PluginHome(dir);
  writeFileSync(join(dir, "quota.json"), JSON.stringify({
    samples: [
      { t: 1, five: { used: 2, resetsAt: 3 }, extra: "x" },
      { t: "1" }, null, 7, { t: 2, five: { used: "a", resetsAt: 3 } }, { t: 3, seven: { used: 1 } },
      { t: 4 },
    ],
    dismissed: { five: 3, seven: "x", other: 1 },
  }));
  assert.deepEqual(new PluginHome(dir).quotaStore().load(), {
    samples: [{ t: 1, five: { used: 2, resetsAt: 3 } }, { t: 4 }],
    dismissed: { five: 3 },
  });
  writeFileSync(join(dir, "quota.json"), "{");
  assert.deepEqual(new PluginHome(dir).quotaStore().load(), { samples: [], dismissed: {} });
});
