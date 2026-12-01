import { test } from "node:test";
import assert from "node:assert/strict";
import * as R from "../src/render.ts";
const agent = (name: string) =>
  ({ key: "k", provider: "claude", account: "d", name, pid: 1, state: "idle", since: 0, badge: 0, startedAt: 0, acked: false }) as any;
test("emoji at any position never break drawing", () => {
  for (let i = 0; i < 40; i++) {
    const name = "a".repeat(i) + "🚀🚀" + "b".repeat(20);
    for (const svg of [R.key(agent(name), 1, false, false), R.detail(agent(name), 1), R.project("/x/" + name)])
      assert.ok(!decodeURIComponent(R.uri(svg)).includes("\uFFFD"), name);
  }
});
test("a lone surrogate is replaced, not thrown", () => {
  assert.ok(R.uri(R.key(agent("a\uD83D"), 1, false, false)).includes("%EF%BF%BD"));
});
test("long names still break at a separator", () => {
  const svg = R.key(agent("streamdeck-agents"), 1, false, false);
  assert.ok(svg.includes(">streamdeck<") && svg.includes(">-agents<"));
});
