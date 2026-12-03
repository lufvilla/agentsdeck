/** Browser demo: simulated sessions drawn by the plugin's real modules. */
import { uri } from "../src/render.ts";
import { Deck } from "../src/deck.ts";
import { Quota } from "../src/quota.ts";
import { PAGE } from "../src/slots.ts";
import type { Agent, AgentState } from "../src/types.ts";

const MIN = 60e3, HOUR = 60 * MIN, boot = Date.now();
const $ = (id: string) => document.getElementById(id)!;
const still = matchMedia("(prefers-reduced-motion: reduce)");
let serial = 0;
function make(name: string, state: AgentState, ago: number, badge = 0): Agent {
  const n = ++serial;
  return { key: `demo-${n}`, provider: "claude", account: "default", name, pid: n, startedAt: n, state, since: boot - ago,
    badge, acked: false, model: "Claude", contextPct: (n * 17) % 80 + 8, costUsd: n * 0.37 };
}
const agents: Agent[] = [
  make("checkout-api", "working", 4 * MIN, 2), make("web-app", "needs", MIN), make("docs-site", "done", 6 * MIN),
  make("data-pipeline", "background", 11 * MIN, 1), make("mobile", "working", 2 * MIN), make("infra", "idle", 38 * MIN),
];
const PROJECTS = ["search", "billing", "design-kit", "cli-tools", "notebook", "website", "sandbox"].map((n) => `/demo/${n}`);

const quota = new Quota();
const fiveReset = boot + 2 * HOUR, sevenReset = boot + 3 * 24 * HOUR;
for (let i = 18; i >= 0; i--) {
  quota.add(boot - i * 10 * MIN, { used: 58 - i * 2.8, resetsAt: fiveReset }, { used: 41 - i * 0.2, resetsAt: sevenReset });
}
let open: string | undefined;
const find = (key?: string) => agents.find((a) => a.key === key);
function set(a: Agent, state: AgentState) { a.state = state; a.since = Date.now(); a.acked = false; if (state !== "working") a.badge = 0; }

const TEXT: Record<AgentState, string> = {
  needs: "Claude wants to run:\n\n  npm test\n\nAllow this command?",
  working: "Working on it…", background: "Turn finished. Background tasks are still running.",
  failed: "The turn ended with an error.", done: "All done.", idle: "Waiting for your next message.",
};
function terminal() {
  const a = find(open), act = $("term-act");
  const title = a ? `Terminal: ${a.name}` : "Terminal", text = a ? TEXT[a.state] : "Press the flashing key to jump to the session that needs you.";
  if ($("term-title").textContent !== title) $("term-title").textContent = title;
  if ($("term-text").textContent === text) return;
  $("term-text").textContent = text;
  act.replaceChildren();
  if (a?.state !== "needs") return;
  for (const [label, next] of [["Allow", "working"], ["Deny", "idle"]] as const) {
    const b = document.createElement("button");
    b.textContent = label; b.id = `answer-${next}`;
    b.onclick = () => { set(a, next); if (next === "working") setTimeout(() => { set(a, "done"); draw(); }, 6000); draw(); };
    act.append(b);
  }
}
// Stand-ins for Claude and the terminal: acknowledging marks a finished turn as seen, focusing opens the session's panel.
const deck = new Deck({
  provider: {
    agents: () => agents,
    acknowledge(key) { const a = find(key); if (a) { a.acked = true; if (a.state === "done") set(a, "idle"); } },
  },
  quota,
  terminal: {
    async focus(pid) { const a = agents.find((x) => x.pid === pid); if (a) open = a.key; return !!a; },
    async launch(path, resume) {
      const a = make(path.split("/").pop()!, resume ? "working" : "idle", 0);
      a.since = Date.now(); agents.push(a); open = a.key;
      if (resume) setTimeout(() => { set(a, "done"); draw(); }, 6000);
      return true;
    },
  },
  projects: () => PROJECTS,
  flashing: () => !still.matches,
});
async function press(done: Promise<boolean>) { draw(); await done; draw(); }

const image = (host: HTMLElement) => host.appendChild(Object.assign(document.createElement("img"), { alt: "", draggable: false }));
function button(host: HTMLElement, id: string, label: string, cls = "") {
  const b = Object.assign(document.createElement("button"), { id, className: cls, type: "button" });
  b.setAttribute("aria-label", label);
  return host.appendChild(b);
}
const keyButtons = Array.from({ length: PAGE }, (_, i) => {
  const b = button($("keys"), `key-${i}`, "Key"), img = image(b);
  const down = () => press(deck.keyDown(i, Date.now()));
  const up = () => press(deck.keyUp(i, Date.now()));
  b.onpointerdown = (e) => { if (e.button === 0) down(); };
  b.onpointerup = up;
  b.oncontextmenu = (e) => e.preventDefault();
  b.onkeydown = (e) => { if ((e.key === "Enter" || e.key === " ") && !e.repeat) { e.preventDefault(); down(); } };
  b.onkeyup = (e) => { if (e.key === "Enter" || e.key === " ") up(); };
  return { b, img };
});
function turn(c: number, d: number) { deck.dialRotate(c, d, Date.now()); draw(); }
const segments = ["Sessions", "5-hour quota", "7-day quota", "Pages"].map((name, c) => {
  const s = button($("strip"), `segment-${c}`, name), img = image(s);
  s.onclick = () => press(deck.touchTap(c, Date.now()));
  const d = $("dials").appendChild(Object.assign(document.createElement("div"), { className: "dial" }));
  const turns = c === 0 || c === 3;
  if (turns) { const l = button(d, `left-${c}`, `${name}: turn left`, "turn"); l.textContent = "‹"; l.onclick = () => turn(c, -1); }
  button(d, `push-${c}`, `${name}: push`, "knob").onclick = () => press(deck.dialPush(c, Date.now()));
  if (turns) { const r = button(d, `right-${c}`, `${name}: turn right`, "turn"); r.textContent = "›"; r.onclick = () => turn(c, 1); }
  return img;
});
function put(img: HTMLImageElement, svg: string) { const u = uri(svg); if (img.getAttribute("src") !== u) img.src = u; }
function draw() {
  const f = deck.frame(Date.now());
  keyButtons.forEach(({ b, img }, i) => {
    put(img, f.keys[i].svg);
    if (b.getAttribute("aria-label") !== f.keys[i].label) b.setAttribute("aria-label", f.keys[i].label);
  });
  segments.forEach((img, c) => put(img, f.dials[c].svg));
  terminal();
}
draw();
setInterval(draw, 500);
// Once the visitor has answered, another session asks, so there is always something to press.
setInterval(() => {
  if (agents.some((a) => a.state === "needs")) return;
  const a = agents.find((x) => x.state === "working" && x.key !== open);
  if (a) { set(a, "needs"); draw(); }
}, 15e3);
