import { test } from "node:test";
import assert from "node:assert/strict";
import { Deck, type Terminal } from "../src/deck.ts";
import { Quota } from "../src/quota.ts";
import type { Agent, AgentState, Provider } from "../src/types.ts";

const agent = (key: string, state: AgentState = "idle", o: Partial<Agent> = {}): Agent => ({
  key, provider: "claude", account: "default", name: key, pid: Number(key.replace(/\D/g, "")) || 1,
  state, since: 0, badge: 0, startedAt: Number(key.replace(/\D/g, "")) || 1, acked: false, ...o,
});
function setup(o: { agents?: Agent[]; projects?: string[]; focus?: boolean; launch?: boolean; quota?: Quota; flashing?: () => boolean } = {}) {
  const acked: string[] = [], focused: number[] = [], launched: { path: string; resume: boolean }[] = [];
  const provider: Provider & { list: Agent[] } = {
    list: o.agents ?? [],
    agents() { return this.list; },
    acknowledge(key) { acked.push(key); },
  };
  const terminal: Terminal = {
    async focus(pid) { focused.push(pid); return o.focus ?? true; },
    async launch(path, resume) { launched.push({ path, resume }); return o.launch ?? true; },
  };
  const deck = new Deck({ provider, quota: o.quota ?? new Quota(), terminal, projects: () => o.projects ?? [], flashing: o.flashing });
  return { deck, provider, acked, focused, launched };
}
const labels = (d: Deck, now: number) => d.frame(now).keys.map((k) => k.label);

test("pressing an agent's key focuses it, then acknowledges it", async () => {
  const { deck, acked, focused } = setup({ agents: [agent("a1", "done")] });
  assert.equal(labels(deck, 0)[0], "a1: done");
  assert.equal(await deck.keyDown(0, 0), false);
  assert.deepEqual(focused, [1]);
  assert.deepEqual(acked, ["a1"]);
});

test("a failed focus alerts and leaves the agent unacknowledged", async () => {
  const { deck, acked } = setup({ agents: [agent("a1", "needs")], focus: false });
  assert.equal(await deck.keyDown(0, 0), true);
  assert.deepEqual(acked, []);
});

test("an empty key opens the picker; the opening press never launches", async () => {
  const { deck, launched } = setup({ projects: ["/p/api", "/p/web"] });
  assert.equal(labels(deck, 0)[0], "Empty key: open a project");
  assert.equal(await deck.keyDown(0, 0), false);
  assert.equal(await deck.keyUp(0, 50), false);
  assert.deepEqual(launched, []);
  assert.deepEqual(labels(deck, 60).slice(0, 3), ["Open api", "Open web", "Open nothing"]);
  assert.equal(labels(deck, 60)[7], "Cancel");
});

test("in the picker, a tap launches and a hold resumes", async () => {
  const { deck, launched } = setup({ projects: ["/p/api"] });
  await deck.keyDown(3, 0); await deck.keyUp(3, 10);
  await deck.keyDown(0, 100); await deck.keyUp(0, 200);
  assert.equal(labels(deck, 201)[0], "Empty key: open a project");
  await deck.keyDown(3, 300); await deck.keyUp(3, 310);
  await deck.keyDown(0, 400); await deck.keyUp(0, 1400);
  assert.deepEqual(launched, [{ path: "/p/api", resume: false }, { path: "/p/api", resume: true }]);
});

test("cancel, an empty picker key and the timeout launch nothing", async () => {
  const { deck, launched } = setup({ projects: ["/p/api"] });
  await deck.keyDown(5, 0); await deck.keyUp(5, 10);
  await deck.keyDown(3, 20); await deck.keyUp(3, 30);
  await deck.keyDown(7, 40); await deck.keyUp(7, 50);
  assert.equal(labels(deck, 60)[0], "Empty key: open a project");
  await deck.keyDown(5, 100); await deck.keyUp(5, 110);
  assert.equal(labels(deck, 10_110)[0], "Empty key: open a project");
  await deck.keyDown(0, 10_111); await deck.keyUp(0, 10_112);
  assert.deepEqual(launched, []);
});

test("an eighth project never replaces cancel", async () => {
  const { deck } = setup({ projects: Array.from({ length: 9 }, (_, i) => "/p/" + i) });
  await deck.keyDown(0, 0);
  assert.equal(labels(deck, 1)[7], "Cancel");
});

test("no projects or a failed launch alerts", async () => {
  assert.equal(await setup().deck.keyDown(0, 0), true);
  const { deck } = setup({ projects: ["/p/api"], launch: false });
  await deck.keyDown(0, 0); await deck.keyUp(0, 10);
  await deck.keyDown(0, 20);
  assert.equal(await deck.keyUp(0, 30), true);
});

test("turning the first dial selects by urgency and shows the selected agent's page", async () => {
  const many = Array.from({ length: 9 }, (_, i) => agent("a" + (i + 1)));
  many[8] = agent("a9", "needs");
  const { deck, acked } = setup({ agents: many });
  deck.dialRotate(0, 1, 0);
  assert.equal(labels(deck, 1)[0], "a9: needs");
  assert.match(deck.frame(1).dials[0].svg, />a9</);
  await deck.dialPush(0, 2);
  assert.deepEqual(acked, ["a9"]);
});

test("the selection clears when its agent ends, after 15 s, or on a tap", async () => {
  const { deck, provider } = setup({ agents: [agent("a1"), agent("a2")] });
  const selected = (now: number) => />a\d</.test(deck.frame(now).dials[0].svg);
  deck.dialRotate(0, 1, 0);
  assert.ok(selected(1));
  assert.ok(!selected(15_001));
  deck.dialRotate(0, 1, 20_000);
  provider.list = [agent("a3")];
  assert.ok(!selected(20_001));
  provider.list = [agent("a1")];
  deck.dialRotate(0, 1, 30_000);
  await deck.touchTap(0, 30_001);
  assert.ok(!selected(30_002));
});

test("pushing the first dial with nothing selected jumps to the most urgent agent", async () => {
  const { deck, focused } = setup({ agents: [agent("a1"), agent("a2", "failed")] });
  await deck.dialPush(0, 0);
  assert.deepEqual(focused, [2]);
});

test("the page dial turns pages and a push returns to the first", async () => {
  const { deck } = setup({ agents: Array.from({ length: 9 }, (_, i) => agent("a" + (i + 1))) });
  deck.dialRotate(3, 1, 0);
  assert.equal(labels(deck, 1)[0], "a9: idle");
  assert.match(deck.frame(1).dials[3].svg, /Page 2 of 2/);
  deck.dialRotate(3, 1, 2);
  assert.match(deck.frame(3).dials[3].svg, /Page 2 of 2/);
  await deck.dialPush(3, 4);
  assert.equal(labels(deck, 5)[0], "a1: idle");
});

test("a quota dial shows the reset alert until pushed, then toggles details", async () => {
  const R = 1e9, quota = new Quota();
  quota.add(R - 9e5, { used: 100, resetsAt: R });
  const { deck } = setup({ quota });
  assert.match(deck.frame(R + 1).dials[1].svg, /Limit reset/);
  await deck.dialPush(1, R + 2);
  assert.doesNotMatch(deck.frame(R + 3).dials[1].svg, /Limit reset/);
  const live = new Quota();
  live.add(R - 9e5, { used: 40, resetsAt: R + 3600e3 });
  const d = setup({ quota: live }).deck;
  const before = d.frame(R).dials[1].svg;
  await d.dialPush(1, R);
  assert.notEqual(d.frame(R).dials[1].svg, before);
});

test("the listener note shows on the page dial", () => {
  const { deck } = setup();
  deck.setNote("Hook listener is off");
  assert.match(deck.frame(0).dials[3].svg, /Hook listener is off/);
});

test("an agent that wants you flashes, unless flashing is off", () => {
  const on = setup({ agents: [agent("a1", "needs")] }).deck;
  assert.notEqual(on.frame(0).keys[0].svg, on.frame(500).keys[0].svg);
  const off = setup({ agents: [agent("a1", "needs")], flashing: () => false }).deck;
  assert.equal(off.frame(0).keys[0].svg, off.frame(500).keys[0].svg);
});
