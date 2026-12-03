import { test } from "node:test";
import assert from "node:assert/strict";
import { request } from "node:http";
import { mkdtempSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { ClaudeProvider, parseHook, parseStatus } from "../src/claude.ts";
import { Slots, byUrgency } from "../src/slots.ts";
import { Quota } from "../src/quota.ts";
import { listen } from "../src/server.ts";
const f = (o = {}) => ({
  pid: 1,
  sessionId: "s",
  cwd: "/x/api",
  startedAt: 1,
  procStart: "p",
  kind: "interactive",
  status: "idle",
  statusUpdatedAt: 1,
  ...o,
});
/** A provider reading a temp sessions folder, with fake processes: pid 1 started at "p". */
function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "sessions-"));
  const started = new Map<number, string | undefined>([[1, "p"]]), dead = new Set<number>();
  let checks = 0;
  const p = new ClaudeProvider({
    sessions: dir,
    processes: { alive: (pid) => !dead.has(pid), startedAt: async (pid) => { checks++; return started.get(pid); } },
  });
  const write = (o = {}) => { const x = f(o); writeFileSync(join(dir, `${x.pid}.json`), JSON.stringify(x)); p.refresh(); };
  const hook = (e: string, o = {}, now = 0) => p.receive("/hook", { hook_event_name: e, session_id: "s", ...o }, now);
  return { p, write, hook, started, dead, checks: () => checks };
}
const settle = () => new Promise((ok) => setImmediate(ok));
const st = (p: ClaudeProvider) => p.agents(1e6)[0].state;
test("turn lifecycle, ack and new prompt", () => {
  const { p, write, hook } = fixture();
  write({ status: "busy" });
  hook("UserPromptSubmit", {}, 10);
  assert.equal(st(p), "working");
  hook("Stop", { background_tasks: [] }, 100);
  write({ statusUpdatedAt: 101 });
  assert.equal(st(p), "done");
  p.acknowledge("1:p");
  assert.equal(st(p), "idle");
  write({ status: "busy", statusUpdatedAt: 200 });
  assert.equal(st(p), "working");
});
test("late busy file does not erase a finished turn", () => {
  const { p, write, hook } = fixture();
  hook("Stop", {}, 100);
  write({ status: "busy", statusUpdatedAt: 50 });
  write({ statusUpdatedAt: 105 });
  assert.equal(st(p), "done");
});
test("waiting needs you; Esc (no hook) goes idle", () => {
  const { p, write, hook } = fixture();
  hook("UserPromptSubmit", {}, 1);
  write({ status: "waiting" });
  assert.equal(st(p), "needs");
  p.acknowledge("1:p");
  assert.equal(st(p), "needs");
  write();
  assert.equal(st(p), "idle");
});
test("running background tasks are not done", () => {
  const { p, write, hook } = fixture();
  write();
  hook("Stop", { background_tasks: [{ id: "b", status: "running", command: "secret" }] }, 5);
  assert.equal(st(p), "background");
  assert.equal(p.agents(9)[0].badge, 1);
  hook("Stop", { background_tasks: [] }, 6);
  assert.equal(st(p), "done");
});
test("subagents counted by id despite stray stops", () => {
  const { p, write, hook } = fixture();
  write({ status: "busy", statusUpdatedAt: 9 });
  hook("SubagentStart", { agent_id: "a" }, 1);
  hook("SubagentStop", { agent_id: "zz", agent_type: "" }, 2);
  assert.equal(p.agents(9)[0].badge, 1);
  hook("SubagentStop", { agent_id: "a" }, 3);
  assert.equal(p.agents(9)[0].badge, 0);
});
test("failure stays until new prompt", () => {
  const { p, write, hook } = fixture();
  write();
  hook("StopFailure", {}, 5);
  assert.equal(st(p), "failed");
  p.acknowledge("1:p");
  assert.equal(st(p), "failed");
  hook("UserPromptSubmit", {}, 6);
  assert.equal(st(p), "idle");
});
test("unknown status format falls back to hooks", () => {
  const { p, write, hook } = fixture();
  write({ status: undefined });
  hook("UserPromptSubmit", {}, 5);
  assert.equal(st(p), "working");
  hook("PermissionRequest", {}, 6);
  assert.equal(st(p), "needs");
  hook("Stop", {}, 7);
  assert.equal(st(p), "done");
});
test("private text is dropped", () => {
  const s = JSON.stringify([
    parseHook({
      hook_event_name: "Stop",
      session_id: "s",
      prompt: "SECRET",
      last_assistant_message: "SECRET",
      tool_input: { command: "SECRET" },
      background_tasks: [{ id: "b", status: "running", command: "SECRET", description: "SECRET" }],
    }),
    parseStatus({ session_id: "s", session_name: "SECRET", transcript_path: "SECRET" }),
  ]);
  assert.ok(!s.includes("SECRET"));
});
test("a dead pid is not shown, and only interactive sessions are", () => {
  const { p, write, dead } = fixture();
  write({ kind: "sdk" });
  assert.equal(p.agents(0).length, 0);
  dead.add(1);
  write();
  assert.equal(p.agents(0).length, 0);
});
test("a reused pid shows until checked, then disappears", async () => {
  const { p, write, started } = fixture();
  started.set(1, "another process");
  write();
  assert.equal(p.agents(0).length, 1);
  await settle();
  assert.equal(p.agents(0).length, 0);
  p.refresh();
  assert.equal(p.agents(0).length, 0);
});
test("each session is checked once", async () => {
  const { p, write, checks } = fixture();
  write();
  await settle();
  p.refresh(); p.refresh();
  await settle();
  assert.equal(checks(), 1);
  assert.equal(p.agents(0).length, 1);
});
test("a check that fails keeps the session and retries", async () => {
  const { p, write, started, checks } = fixture();
  started.set(1, undefined);
  write();
  await settle();
  assert.equal(p.agents(0).length, 1);
  p.refresh();
  await settle();
  assert.equal(checks(), 2);
});
test("a status event updates the agent and returns its quota reading", () => {
  const { p, write } = fixture();
  write();
  const q = p.receive("/status", { session_id: "s", model: { display_name: "Opus" }, rate_limits: { five_hour: { used_percentage: 40, resets_at: 100 } } }, 0);
  assert.deepEqual(q, { five: { used: 40, resetsAt: 100_000 }, seven: undefined });
  assert.equal(p.agents(0)[0].model, "Opus");
  assert.equal(p.receive("/status", { session_id: "s" }, 0), undefined);
  assert.equal(p.receive("/hook", { hook_event_name: "Stop", session_id: "s" }, 0), undefined);
  assert.equal(p.receive("/status", "junk", 0), undefined);
});
test("slots are stable and reuse gaps", () => {
  const a = (key: string, startedAt: number) => ({ key, startedAt, state: "idle", since: 0 }) as any;
  const s = new Slots();
  s.update([a("a", 1), a("b", 2), a("c", 3)]);
  s.update([a("a", 1), a("c", 3)]);
  assert.equal(s.indexOf("c"), 2);
  s.update([a("a", 1), a("c", 3), a("d", 4)]);
  assert.equal(s.indexOf("d"), 1);
  s.update(Array.from({ length: 9 }, (_, i) => a("n" + i, i)));
  assert.equal(s.pages, 2);
  assert.deepEqual(
    byUrgency([{ ...a("x", 1) }, { ...a("y", 1), state: "needs" }]).map((x) => x.key),
    ["y", "x"],
  );
});
const H = 3600e3,
  R = 100 * H;
test("quota levels, pace and reset", () => {
  let q = new Quota();
  const at = R - 2.5 * H;
  q.add(at, { used: 60, resetsAt: R });
  let x = q.forecast("five", at)!;
  assert.equal(Math.round(x.projected!), 120);
  assert.equal(x.level, "warning");
  assert.ok(x.hitsAt! > at && x.hitsAt! < R);
  q = new Quota();
  q.add(at, { used: 20, resetsAt: R });
  assert.equal(q.forecast("five", at)!.level, "good");
  q.add(at + 1, { used: 91, resetsAt: R });
  assert.equal(q.forecast("five", at + 1)!.level, "critical");
  assert.equal(q.forecast("five", R + 1)!.expired, true);
});
test("stale lower reading ignored, new window accepted, old pruned", () => {
  const q = new Quota();
  q.add(R - H, { used: 50, resetsAt: R });
  q.add(R - H + 1, { used: 40, resetsAt: R });
  assert.equal(q.forecast("five", R - H + 1)!.used, 50);
  q.add(R + 1, { used: 2, resetsAt: R + 5 * H });
  assert.equal(q.forecast("five", R + 1)!.used, 2);
  q.add(R + 15 * 86400e3, { used: 1, resetsAt: R + 15 * 86400e3 + H });
  assert.equal(q.samples.length, 1);
});
test("no forecast too early in a window", () => {
  const q = new Quota();
  const t = R - 5 * H + 60e3;
  q.add(t, { used: 5, resetsAt: R });
  assert.equal(q.forecast("five", t)!.projected, undefined);
});
test("listener rejects bad token, origin, host, size and junk", async () => {
  const got: any[] = [];
  const socket = join(mkdtempSync(join(tmpdir(), "agents-")), "s");
  const s = await listen("tok", (_, b) => got.push(b), socket);
  const go = (headers: any, body = '{"a":1}', path = "/hook") =>
    new Promise<number>((ok, no) => {
      const q = request({ socketPath: socket, host: "127.0.0.1", path, method: "POST", headers }, (r) => {
        r.resume();
        ok(r.statusCode!);
      });
      q.on("error", no);
      q.end(body);
    });
  const t = { "x-agents-token": "tok" };
  assert.equal(await go({}), 401);
  assert.equal(await go({ "x-agents-token": "bad" }), 401);
  assert.equal(await go({ ...t, origin: "http://evil" }), 403);
  assert.equal(await go({ ...t, host: "evil.com" }), 403);
  assert.equal(await go(t, "{"), 400);
  assert.equal(await go(t, "{}", "/x"), 404);
  assert.equal(await go(t, "x".repeat(1024 * 1024 + 9)), 413);
  assert.equal(got.length, 0);
  assert.equal(await go(t), 204);
  assert.equal(got.length, 1);
  s.close();
});
test("socket is private, a live one is kept and a stale one replaced", async () => {
  const socket = join(mkdtempSync(join(tmpdir(), "agents-")), "s");
  const s = await listen("tok", () => {}, socket);
  assert.equal(statSync(socket).mode & 0o777, 0o600);
  await assert.rejects(listen("tok", () => {}, socket), { code: "EADDRINUSE" });
  s.close();
  // a process that dies without cleaning up leaves the file behind
  const die = `require("net").createServer().listen(process.argv[1], () => process.kill(process.pid, "SIGKILL"))`;
  spawnSync(process.execPath, ["-e", die, socket]);
  assert.ok(statSync(socket).isSocket());
  (await listen("tok", () => {}, socket)).close();
});
