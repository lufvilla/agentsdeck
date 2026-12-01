import { test } from "node:test";
import assert from "node:assert/strict";
import { Picker, CANCEL, HOLD_MS, PICK_MS } from "../src/picker.ts";
import { Quota } from "../src/quota.ts";
test("opening press never launches", () => {
  const p = new Picker();
  p.open(["/a"], 0);
  assert.equal(p.up(0, 50), undefined);
  assert.ok(p.isOpen(60));
});
test("tap launches, hold resumes", () => {
  const p = new Picker();
  p.open(["/a"], 0);
  p.down(0, 100);
  assert.deepEqual(p.up(0, 200), { path: "/a", resume: false });
  assert.ok(!p.isOpen(201));
  p.open(["/a"], 0);
  p.down(0, 100);
  assert.deepEqual(p.up(0, 100 + HOLD_MS), { path: "/a", resume: true });
});
test("cancel, empty slot and timeout launch nothing", () => {
  const p = new Picker();
  p.open(["/a"], 0);
  p.down(3, 10);
  assert.equal(p.up(3, 20), undefined);
  p.down(CANCEL, 30);
  assert.equal(p.up(CANCEL, 40), "cancel");
  p.open(["/a"], 0);
  assert.ok(!p.isOpen(PICK_MS));
  p.down(0, PICK_MS + 1);
  assert.equal(p.up(0, PICK_MS + 2), undefined);
});
test("eighth project never replaces cancel", () => {
  const p = new Picker();
  p.open(
    Array.from({ length: 9 }, (_, i) => "/" + i),
    0,
  );
  assert.equal(p.at(CANCEL), undefined);
});
const R = 1e9;
test("reset alert only after a hit limit resets, until dismissed or resumed", () => {
  const q = new Quota();
  q.add(R - 9e5, { used: 100, resetsAt: R });
  assert.equal(q.resetAlert("five", R - 1), false);
  assert.equal(q.resetAlert("five", R + 1), true);
  assert.equal(q.resetAlert("seven", R + 1), false);
  assert.equal(q.resetAlert("five", R + 3 * 3600e3), false);
  q.dismissReset("five");
  assert.equal(q.resetAlert("five", R + 1), false);
  const r = new Quota();
  r.add(R - 9e5, { used: 100, resetsAt: R });
  r.add(R + 5, { used: 1, resetsAt: R + 5 * 3600e3 });
  assert.equal(r.resetAlert("five", R + 6), false);
  const l = new Quota();
  l.add(R - 9e5, { used: 80, resetsAt: R });
  assert.equal(l.resetAlert("five", R + 1), false);
});
