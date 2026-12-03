import streamDeck, { DeviceType, SingletonAction, type DialAction, type KeyAction } from "@elgato/streamdeck";
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os"; import { join } from "node:path"; import { randomBytes } from "node:crypto";
import { ClaudeProvider, parseHook, parseStatus, type SessionFile } from "./claude.ts";
import { Quota } from "./quota.ts"; import { Deck } from "./deck.ts";
import { listen } from "./server.ts"; import { focus, launch } from "./ghostty.ts"; import { uri } from "./render.ts";
import type { Sample } from "./types.ts";
const log = streamDeck.logger, HOME = join(homedir(), ".streamdeck-agents"), SESSIONS = join(homedir(), ".claude", "sessions");
const HIST = join(HOME, "history.json"), HEADER = join(HOME, "token.header"), SOCKET = join(HOME, "agents.sock");
mkdirSync(HOME, { recursive: true, mode: 0o700 }); chmodSync(HOME, 0o700);
const save = (p: string, s: string) => { writeFileSync(p + ".tmp", s, { mode: 0o600 }); renameSync(p + ".tmp", p); };
function token(): string {
  try { const m = /^X-Agents-Token: ([0-9a-f]{64})\s*$/.exec(readFileSync(HEADER, "utf8")); if (m) { chmodSync(HEADER, 0o600); return m[1]; } } catch {}
  const t = randomBytes(32).toString("hex"); save(HEADER, `X-Agents-Token: ${t}\n`); return t;
}
function history(): Sample[] { try { const h = JSON.parse(readFileSync(HIST, "utf8")); return Array.isArray(h) ? h : []; } catch { return []; } }
const PROJECTS = join(homedir(), "projects");
/** Newest first; read when the picker opens, so nothing is stored. */
function projects(): string[] {
  try {
    return readdirSync(PROJECTS).filter((n) => !n.startsWith(".")).map((n) => join(PROJECTS, n))
      .flatMap((p) => { try { const s = statSync(p); return s.isDirectory() ? [{ p, m: s.mtimeMs }] : []; } catch { return []; } })
      .sort((a, b) => b.m - a.m).map((x) => x.p);
  } catch { return []; }
}
const claude = new ClaudeProvider(), quota = new Quota(history());
const deck = new Deck({ provider: claude, quota, terminal: { focus, launch }, projects });

function refresh() {
  const files: SessionFile[] = [];
  try {
    for (const n of readdirSync(SESSIONS)) {
      if (!/^\d+\.json$/.test(n)) continue;
      try { const f = JSON.parse(readFileSync(join(SESSIONS, n), "utf8")); process.kill(f.pid, 0); files.push(f); } catch { /* dead or half-written */ }
    }
  } catch { /* no sessions folder yet */ }
  claude.setFiles(files);
}
// Redraw only what changed, so flashing (1 Hz) is the only steady traffic.
const drawn = new Map<string, string>();
function put(id: string, svg: string, send: (u: string) => Promise<void>) {
  if (drawn.get(id) === svg) return; drawn.set(id, svg); send(uri(svg)).catch(() => drawn.delete(id));
}
function draw() {
  const f = deck.frame(Date.now());
  for (const a of keys.actions) {
    if (!a.isKey() || !a.coordinates) continue;
    const k = f.keys[a.coordinates.row * 4 + a.coordinates.column];
    if (k) put(a.id, k.svg, (u) => a.setImage(u));
  }
  for (const a of dials.actions) {
    if (!a.isDial()) continue;
    const d = f.dials[a.coordinates.column];
    if (d) put(a.id, d.svg, (u) => a.setFeedback({ canvas: u }));
  }
}
function tick() { try { refresh(); draw(); } catch (e) { log.error(`tick: ${e instanceof Error ? e.message : "error"}`); } }
/** Draw at once, then again when the press settles; alert on the control that was pressed. */
async function press(done: Promise<boolean>, act: KeyAction<any> | DialAction<any>) {
  tick();
  if (await done) { log.warn("press failed"); await act.showAlert(); }
  tick();
}

class Keys extends SingletonAction {
  override readonly manifestId = "com.lufvilla.agents.slot";
  override onWillAppear(ev: any) { drawn.delete(ev.action.id); installed(); }
  override onKeyDown(ev: any) {
    const c = ev.action.coordinates; if (c) return press(deck.keyDown(c.row * 4 + c.column, Date.now()), ev.action);
  }
  override onKeyUp(ev: any) {
    const c = ev.action.coordinates; if (c) return press(deck.keyUp(c.row * 4 + c.column, Date.now()), ev.action);
  }
}
class Dials extends SingletonAction {
  override readonly manifestId = "com.lufvilla.agents.dial";
  override onWillAppear(ev: any) { drawn.delete(ev.action.id); installed(); }
  override onDialRotate(ev: any) { deck.dialRotate(ev.action.coordinates.column, ev.payload.ticks, Date.now()); tick(); }
  override onDialDown(ev: any) { return press(deck.dialPush(ev.action.coordinates.column, Date.now()), ev.action); }
  override onTouchTap(ev: any) { return press(deck.touchTap(ev.action.coordinates.column, Date.now()), ev.action); }
}
const keys = new Keys(), dials = new Dials();
streamDeck.actions.registerAction(keys); streamDeck.actions.registerAction(dials);
listen(token(), (path, body) => {
  if (path === "/hook") { const e = parseHook(body); if (e) claude.hook(e, Date.now()); }
  else { const s = parseStatus(body); if (s) { claude.status(s); if (quota.add(Date.now(), s.five, s.seven)) save(HIST, JSON.stringify(quota.samples)); } }
  tick(); setTimeout(tick, 150); // the session file is sometimes written just after the hook
}, SOCKET).then(() => log.info("listening"), (e) => { deck.setNote("Hook listener is off"); log.error(`listen failed: ${e.code}`); });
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
