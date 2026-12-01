import { test } from "node:test";
import assert from "node:assert/strict";
import { request } from "node:http";
import { mkdtempSync, statSync } from "node:fs";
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
const h = (e: string, o = {}) => parseHook({ hook_event_name: e, session_id: "s", ...o })!;
const st = (p: ClaudeProvider) => p.agents(1e6)[0].state;
test("turn lifecycle, ack and new prompt", () => {
  const p = new ClaudeProvider();
  p.setFiles([f({ status: "busy" })]);
  p.hook(h("UserPromptSubmit"), 10);
  assert.equal(st(p), "working");
  p.hook(h("Stop", { background_tasks: [] }), 100);
  p.setFiles([f({ statusUpdatedAt: 101 })]);
  assert.equal(st(p), "done");
  p.acknowledge("1:p");
  assert.equal(st(p), "idle");
  p.setFiles([f({ status: "busy", statusUpdatedAt: 200 })]);
  assert.equal(st(p), "working");
});
test("late busy file does not erase a finished turn", () => {
  const p = new ClaudeProvider();
  p.hook(h("Stop"), 100);
  p.setFiles([f({ status: "busy", statusUpdatedAt: 50 })]);
  p.setFiles([f({ statusUpdatedAt: 105 })]);
  assert.equal(st(p), "done");
});
test("waiting needs you; Esc (no hook) goes idle", () => {
  const p = new ClaudeProvider();
  p.hook(h("UserPromptSubmit"), 1);
  p.setFiles([f({ status: "waiting" })]);
  assert.equal(st(p), "needs");
  p.acknowledge("1:p");
  assert.equal(st(p), "needs");
  p.setFiles([f()]);
  assert.equal(st(p), "idle");
});
test("running background tasks are not done", () => {
  const p = new ClaudeProvider();
  p.setFiles([f()]);
  p.hook(h("Stop", { background_tasks: [{ id: "b", status: "running", command: "secret" }] }), 5);
  assert.equal(st(p), "background");
  assert.equal(p.agents(9)[0].badge, 1);
  p.hook(h("Stop", { background_tasks: [] }), 6);
  assert.equal(st(p), "done");
});
test("subagents counted by id despite stray stops", () => {
  const p = new ClaudeProvider();
  p.setFiles([f({ status: "busy", statusUpdatedAt: 9 })]);
  p.hook(h("SubagentStart", { agent_id: "a" }), 1);
  p.hook(h("SubagentStop", { agent_id: "zz", agent_type: "" }), 2);
  assert.equal(p.agents(9)[0].badge, 1);
  p.hook(h("SubagentStop", { agent_id: "a" }), 3);
  assert.equal(p.agents(9)[0].badge, 0);
});
test("failure stays until new prompt", () => {
  const p = new ClaudeProvider();
  p.setFiles([f()]);
  p.hook(h("StopFailure"), 5);
  assert.equal(st(p), "failed");
  p.acknowledge("1:p");
  assert.equal(st(p), "failed");
  p.hook(h("UserPromptSubmit"), 6);
  assert.equal(st(p), "idle");
});
test("unknown status format falls back to hooks", () => {
  const p = new ClaudeProvider();
  p.setFiles([f({ status: undefined })]);
  p.hook(h("UserPromptSubmit"), 5);
  assert.equal(st(p), "working");
  p.hook(h("PermissionRequest"), 6);
  assert.equal(st(p), "needs");
  p.hook(h("Stop"), 7);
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
