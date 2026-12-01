import streamDeck, { DeviceType, SingletonAction, type DialAction, type KeyAction } from "@elgato/streamdeck";
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os"; import { join } from "node:path"; import { randomBytes } from "node:crypto";
import { ClaudeProvider, parseHook, parseStatus, type SessionFile } from "./claude.ts";
import { Quota, LENGTH } from "./quota.ts"; import { Slots, PAGE, byUrgency, wantsYou } from "./slots.ts";
import { listen } from "./server.ts"; import { focus, launch } from "./ghostty.ts"; import { Picker, CANCEL } from "./picker.ts"; import * as R from "./render.ts";
import type { Agent, Sample } from "./types.ts";
const log = streamDeck.logger, HOME = join(homedir(), ".streamdeck-agents"), SESSIONS = join(homedir(), ".claude", "sessions");
const HIST = join(HOME, "history.json"), HEADER = join(HOME, "token.header"), SOCKET = join(HOME, "agents.sock");
mkdirSync(HOME, { recursive: true, mode: 0o700 }); chmodSync(HOME, 0o700);
const save = (p: string, s: string) => { writeFileSync(p + ".tmp", s, { mode: 0o600 }); renameSync(p + ".tmp", p); };
function token(): string {
  try { const m = /^X-Agents-Token: ([0-9a-f]{64})\s*$/.exec(readFileSync(HEADER, "utf8")); if (m) { chmodSync(HEADER, 0o600); return m[1]; } } catch {}
  const t = randomBytes(32).toString("hex"); save(HEADER, `X-Agents-Token: ${t}\n`); return t;
}
function history(): Sample[] { try { const h = JSON.parse(readFileSync(HIST, "utf8")); return Array.isArray(h) ? h : []; } catch { return []; } }
const claude = new ClaudeProvider(), quota = new Quota(history()), slots = new Slots();
let agents: Agent[] = [], page = 0, selected: string | undefined, selectedAt = 0, note: string | undefined;
const picker = new Picker();
const PROJECTS = join(homedir(), "projects");
/** Newest first; read when the picker opens, so nothing is stored. */
function projects(): string[] {
  try {
    return readdirSync(PROJECTS).filter((n) => !n.startsWith(".")).map((n) => join(PROJECTS, n))
      .flatMap((p) => { try { const s = statSync(p); return s.isDirectory() ? [{ p, m: s.mtimeMs }] : []; } catch { return []; } })
      .sort((a, b) => b.m - a.m).map((x) => x.p);
  } catch { return []; }
}
const more = { five: false, seven: false };

function refresh() {
  const files: SessionFile[] = [];
  try {
    for (const n of readdirSync(SESSIONS)) {
      if (!/^\d+\.json$/.test(n)) continue;
      try { const f = JSON.parse(readFileSync(join(SESSIONS, n), "utf8")); process.kill(f.pid, 0); files.push(f); } catch { /* dead or half-written */ }
    }
  } catch { /* no sessions folder yet */ }
  claude.setFiles(files); agents = claude.agents(Date.now()); slots.update(agents);
  page = Math.min(page, slots.pages - 1);
  if (selected && (!agents.some((a) => a.key === selected) || Date.now() - selectedAt > 15e3)) selected = undefined;
}
const find = (k?: string) => agents.find((a) => a.key === k);
async function jump(a: Agent | undefined, act: KeyAction<any> | DialAction<any>) {
  if (!a) return;
  claude.acknowledge(a.key); tick();
  if (!(await focus(a.pid))) { log.warn("focus failed"); await act.showAlert(); }
}
// Redraw only what changed, so flashing (1 Hz) is the only steady traffic.
const drawn = new Map<string, string>();
function put(id: string, svg: string, send: (u: string) => Promise<void>) {
  if (drawn.get(id) === svg) return; drawn.set(id, svg); send(R.uri(svg)).catch(() => drawn.delete(id));
}
function draw() {
  const now = Date.now(), off = Math.floor(now / 500) % 2 === 1;
  for (const a of keys.actions) {
    if (!a.isKey() || !a.coordinates) continue;
    const i = a.coordinates.row * 4 + a.coordinates.column;
    if (picker.isOpen(now)) { put(a.id, i === CANCEL ? R.cancel() : R.project(picker.at(i)), (u) => a.setImage(u)); continue; }
    const g = find(slots.at(page * PAGE + i));
    put(a.id, R.key(g, now, !!g && wantsYou(g) && off, !!g && g.key === selected), (u) => a.setImage(u));
  }
  for (const a of dials.actions) {
    if (!a.isDial()) continue;
    const sel = find(selected), c = a.coordinates.column;
    const svg = c === 0 ? (sel ? R.detail(sel, now) : R.overview(agents))
      : c === 1 && quota.resetAlert("five", now) ? R.resetAlert("Claude 5h", off) : c === 2 && quota.resetAlert("seven", now) ? R.resetAlert("Claude 7d", off)
      : c === 1 ? R.quota("Claude 5h", quota.forecast("five", now), LENGTH.five, now, more.five)
      : c === 2 ? R.quota("Claude 7d", quota.forecast("seven", now), LENGTH.seven, now, more.seven)
      : R.page(page, slots.pages, agents.filter((x) => wantsYou(x) && Math.floor(slots.indexOf(x.key) / PAGE) !== page).length, note);
    put(a.id, svg, (u) => a.setFeedback({ canvas: u }));
  }
}
function tick() { try { refresh(); draw(); } catch (e) { log.error(`tick: ${e instanceof Error ? e.message : "error"}`); } }

class Keys extends SingletonAction {
  override readonly manifestId = "com.lufvilla.agents.slot";
  override onWillAppear(ev: any) { drawn.delete(ev.action.id); installed(); }
  override onKeyDown(ev: any) {
    const c = ev.action.coordinates, now = Date.now(); if (!c) return;
    const i = c.row * 4 + c.column;
    if (picker.isOpen(now)) return picker.down(i, now);
    const a = find(slots.at(page * PAGE + i));
    if (a) return jump(a, ev.action);
    const list = projects(); if (!list.length) return ev.action.showAlert();
    picker.open(list, now); draw();
  }
  override async onKeyUp(ev: any) {
    const c = ev.action.coordinates; if (!c) return;
    const choice = picker.up(c.row * 4 + c.column, Date.now());
    if (!choice) return;
    draw();
    if (choice !== "cancel" && !(await launch(choice.path, choice.resume))) { log.warn("launch failed"); await ev.action.showAlert(); }
  }
}
class Dials extends SingletonAction {
  override readonly manifestId = "com.lufvilla.agents.dial";
  override onWillAppear(ev: any) { drawn.delete(ev.action.id); installed(); }
  override onDialRotate(ev: any) {
    const c = ev.action.coordinates.column, d = Math.sign(ev.payload.ticks);
    if (c === 0 && agents.length) {
      const l = byUrgency(agents), i = l.findIndex((a) => a.key === selected);
      selected = l[i < 0 ? 0 : (i + d + l.length) % l.length].key; selectedAt = Date.now();
      page = Math.floor(slots.indexOf(selected) / PAGE);
    } else if (c === 3) page = Math.max(0, Math.min(slots.pages - 1, page + d));
    draw(); // dials 2 and 3 are reserved for switching accounts
  }
  override onDialDown(ev: any) { return this.push(ev); }
  override onTouchTap(ev: any) {
    if (ev.action.coordinates.column === 0) { selected = undefined; draw(); } else return this.push(ev);
  }
  private push(ev: any) {
    const c = ev.action.coordinates.column;
    if (c === 0) return jump(find(selected) ?? byUrgency(agents)[0], ev.action);
    const w = c === 1 ? "five" : c === 2 ? "seven" : undefined;
    if (w && quota.resetAlert(w, Date.now())) { quota.dismissReset(w); return draw(); }
    if (c === 1) more.five = !more.five; if (c === 2) more.seven = !more.seven; if (c === 3) page = 0;
    draw();
  }
}
const keys = new Keys(), dials = new Dials();
streamDeck.actions.registerAction(keys); streamDeck.actions.registerAction(dials);
listen(token(), (path, body) => {
  if (path === "/hook") { const e = parseHook(body); if (e) claude.hook(e, Date.now()); }
  else { const s = parseStatus(body); if (s) { claude.status(s); if (quota.add(Date.now(), s.five, s.seven)) save(HIST, JSON.stringify(quota.samples)); } }
  tick(); setTimeout(tick, 150); // the session file is sometimes written just after the hook
}, SOCKET).then(() => log.info("listening"), (e) => { note = "Hook listener is off"; log.error(`listen failed: ${e.code}`); });
setInterval(tick, 500);
streamDeck.connect();
// Stream Deck installs a bundled profile when asked to switch to it. Ask once per start until our actions
// have actually appeared on the deck (bundled or hand-made profile), then never again.
const OFFERED = join(HOME, "profile-installed");
function installed() { if (!existsSync(OFFERED)) save(OFFERED, "1"); }
const offer = async () => {
  if (existsSync(OFFERED) || [...keys.actions].length || [...dials.actions].length) return;
  for (const d of streamDeck.devices) if (d.isConnected && d.type === DeviceType.StreamDeckPlus) {
    try { await streamDeck.profiles.switchToProfile(d.id, "profiles/Agents"); log.info("asked to install profile"); } catch (e) { log.error(`profile: ${e instanceof Error ? e.message : "error"}`); }
  }
};
setTimeout(offer, 3000);
