import streamDeck, { DeviceType, SingletonAction, type DialAction, type KeyAction } from "@elgato/streamdeck";
import { readdirSync, statSync } from "node:fs";
import { homedir } from "node:os"; import { join } from "node:path";
import { ClaudeProvider } from "./claude.ts"; import { PluginHome } from "./home.ts";
import { Quota } from "./quota.ts"; import { Deck } from "./deck.ts";
import { listen } from "./server.ts"; import { focus, launch } from "./ghostty.ts"; import { uri } from "./render.ts";
const log = streamDeck.logger, home = new PluginHome();
const PROJECTS = join(homedir(), "projects");
/** Newest first; read when the picker opens, so nothing is stored. */
function projects(): string[] {
  try {
    return readdirSync(PROJECTS).filter((n) => !n.startsWith(".")).map((n) => join(PROJECTS, n))
      .flatMap((p) => { try { const s = statSync(p); return s.isDirectory() ? [{ p, m: s.mtimeMs }] : []; } catch { return []; } })
      .sort((a, b) => b.m - a.m).map((x) => x.p);
  } catch { return []; }
}
const claude = new ClaudeProvider(), quota = new Quota(home.quotaStore());
const deck = new Deck({ provider: claude, quota, terminal: { focus, launch }, projects });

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
function tick() { try { claude.refresh(); draw(); } catch (e) { log.error(`tick: ${e instanceof Error ? e.message : "error"}`); } }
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
listen(home.token(), (path, body) => {
  const now = Date.now(), q = claude.receive(path, body, now);
  if (q) quota.add(now, q.five, q.seven);
  tick(); setTimeout(tick, 150); // the session file is sometimes written just after the hook
}, home.socket).then(() => log.info("listening"), (e) => { deck.setNote("Hook listener is off"); log.error(`listen failed: ${e.code}`); });
setInterval(tick, 500);
streamDeck.connect();
// Stream Deck installs a bundled profile when asked to switch to it. Ask once per start until our actions
// have actually appeared on the deck (bundled or hand-made profile), then never again.
const installed = () => home.markProfileInstalled();
const offer = async () => {
  if (home.profileInstalled || [...keys.actions].length || [...dials.actions].length) return;
  for (const d of streamDeck.devices) if (d.isConnected && d.type === DeviceType.StreamDeckPlus) {
    try { await streamDeck.profiles.switchToProfile(d.id, "profiles/Agents"); log.info("asked to install profile"); } catch (e) { log.error(`profile: ${e instanceof Error ? e.message : "error"}`); }
  }
};
setTimeout(offer, 3000);
