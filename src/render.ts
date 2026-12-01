import type { Agent } from "./types.ts"; import type { Forecast } from "./quota.ts";
const C = { surface: "#1a1a19", ink: "#f0efec", ink2: "#c3c2b7", mute: "#8a897f", track: "#383835", accent: "#3987e5", good: "#0ca30c", warning: "#fab219", critical: "#d03b3b" };
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
// Lengths count code points, so a cut never splits an emoji: half of one makes encodeURIComponent throw.
const cut = (s: string, n: number) => { const c = [...s]; return c.length > n ? c.slice(0, n - 1).join("") + "…" : s; };
export const uri = (svg: string) => "data:image/svg+xml," + encodeURIComponent(svg.replace(/\p{Surrogate}/gu, "\uFFFD"));
const T = (x: number, y: number, size: number, s: string, fill = C.ink, anchor = "start", weight = 400) =>
  `<text x="${x}" y="${y}" font-family="Helvetica Neue, Helvetica, Arial" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}">${esc(s)}</text>`;
const wrap = (w: number, h: number, body: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`;
export function dur(ms: number) {
  const m = Math.max(0, Math.round(ms / 60e3)); if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60); return h < 24 ? `${h}h ${m % 60}m` : `${Math.floor(h / 24)}d ${h % 24}h`;
}
/** Name on up to two lines, broken at a separator where possible. */
function lines(name: string, n = 11): string[] {
  const c = [...name]; if (c.length <= n) return [name];
  const head = c.slice(0, n + 1), p = Math.max(head.lastIndexOf("-"), head.lastIndexOf("_"), head.lastIndexOf(" "), head.lastIndexOf("."));
  const at = p >= 3 ? p : n; return [c.slice(0, at).join(""), cut(c.slice(at).join("").replace(/^ /, ""), n)];
}
const LOOK: Record<string, { bg: string; fg: string; label: string; icon: string }> = {
  needs: { bg: C.warning, fg: "#0b0b0b", label: "Needs you", icon: `<path d="M-3-14h6l-1.5 17h-3zM-3 8h6v6h-6z"/>` },
  failed: { bg: C.critical, fg: "#ffffff", label: "Failed", icon: `<path d="M-11-8l3-3 8 8 8-8 3 3-8 8 8 8-3 3-8-8-8 8-3-3 8-8z"/>` },
  done: { bg: C.good, fg: "#ffffff", label: "Done", icon: `<path d="M-13 1l4-4 6 6 11-12 4 4-15 16z"/>` },
  working: { bg: "#16324f", fg: "#f0efec", label: "Working", icon: `<circle r="4" cx="-12"/><circle r="4"/><circle r="4" cx="12"/>` },
  background: { bg: "#16324f", fg: "#f0efec", label: "Tasks", icon: `<path d="M-11-11h16v4h-12v12h-4zM-3-3h15v15h-15z"/>` },
  idle: { bg: "#2a2a28", fg: "#c3c2b7", label: "Idle", icon: `<path d="M-8-10h5v20h-5zM3-10h5v20h-5z"/>` },
};
export function key(a: Agent | undefined, now: number, flashOff: boolean, selected: boolean): string {
  if (!a) return wrap(144, 144, `<rect width="144" height="144" fill="#0b0b0b"/><circle cx="72" cy="72" r="4" fill="#383835"/>`);
  const L = LOOK[a.state], dim = flashOff, bg = dim ? "#1a1a19" : L.bg, fg = dim ? L.bg : L.fg, ls = lines(a.name);
  return wrap(144, 144, `<rect width="144" height="144" fill="${bg}"/>` +
    (dim ? `<rect x="4" y="4" width="136" height="136" rx="10" fill="none" stroke="${L.bg}" stroke-width="6"/>` : "") +
    `<g transform="translate(28 34)" fill="${fg}">${L.icon}</g>` +
    (a.badge ? `<rect x="96" y="16" width="36" height="32" rx="16" fill="${fg}"/>` + T(114, 40, 22, a.badge > 9 ? "9+" : String(a.badge), bg, "middle", 700) : "") +
    ls.map((l, i) => T(72, (ls.length > 1 ? 76 : 88) + i * 25, 22, l, fg, "middle", 700)).join("") +
    T(72, 131, 18, `${L.label} ${dur(now - a.since)}`.slice(0, 18), fg, "middle") +
    (selected ? `<rect x="2" y="2" width="140" height="140" fill="none" stroke="#f0efec" stroke-width="4"/>` : ""));
}
const seg = (body: string) => wrap(200, 100, `<rect width="200" height="100" fill="${C.surface}"/>` + body);
export function overview(a: Agent[]): string {
  const n = (s: string) => a.filter((x) => x.state === s).length, rows = [["needs", C.warning, "need you"], ["failed", C.critical, "failed"], ["done", C.good, "done"]]
    .filter(([s]) => n(s)), busy = n("working") + n("background");
  const list = [...rows.map(([s, c, l]) => [c, `${n(s)} ${l}`]), ...(busy ? [[C.accent, `${busy} working`]] : []), ...(n("idle") ? [[C.mute, `${n("idle")} idle`]] : [])].slice(0, 4);
  return seg(T(12, 20, 14, "Agents", C.ink2) + T(12, 70, 46, String(a.length), C.ink, "start", 700) +
    (list.length ? list.map(([c, l], i) => `<circle cx="88" cy="${30 + i * 19}" r="5" fill="${c}"/>` + T(100, 35 + i * 19, 14, l)).join("") : T(88, 60, 14, "None running", C.mute)));
}
export function detail(a: Agent, now: number): string {
  const ctx = a.contextPct, c = ctx === undefined ? C.mute : ctx >= 90 ? C.critical : ctx >= 70 ? C.warning : C.accent;
  return seg(T(12, 20, 15, cut(a.name, 22), C.ink, "start", 700) + T(12, 40, 13, `${LOOK[a.state].label} ${dur(now - a.since)}`, C.ink2) +
    T(12, 60, 13, a.model ? cut(a.model, 14) : "Model unknown", C.ink2) + T(188, 60, 13, a.costUsd === undefined ? "" : `$${a.costUsd.toFixed(2)}`, C.ink, "end") +
    T(12, 80, 12, "Context", C.mute) + T(188, 80, 13, ctx === undefined ? "–" : `${Math.round(ctx)}%`, C.ink, "end") + meter(12, 87, 176, ctx ?? 0, c));
}
const meter = (x: number, y: number, w: number, pct: number, fill: string) =>
  `<rect x="${x}" y="${y}" width="${w}" height="6" rx="3" fill="${C.track}"/>` + (pct > 0 ? `<rect x="${x}" y="${y}" width="${Math.max(6, (w * Math.min(100, pct)) / 100).toFixed(1)}" height="6" rx="3" fill="${fill}"/>` : "");
export function quota(title: string, f: Forecast | undefined, len: number, now: number, more: boolean): string {
  if (!f) return seg(T(12, 20, 14, title, C.ink2) + T(12, 52, 17, "No reading yet") + T(12, 74, 12, "Send a message in Claude", C.mute));
  if (f.expired) return seg(T(12, 20, 14, title, C.ink2) + T(12, 52, 17, "Window reset") + T(12, 74, 12, "Updates on next message", C.mute));
  const col = f.level === "critical" ? C.critical : f.level === "warning" ? C.warning : C.accent, stale = f.ageMs > 10 * 60e3;
  const mark = f.level === "good" ? "" : `<path d="M0-7L8 7H-8z" fill="${col}" transform="translate(${more ? 186 : 18} 81)"/>`;
  const note = f.used >= 100 ? "Limit reached" : f.hitsAt ? `Full in ${dur(f.hitsAt - now)}` : f.level === "critical" ? "Nearly full" : f.level === "warning" ? "Running high" : stale ? `Read ${dur(f.ageMs)} ago` : f.projected === undefined ? "Pace: too early" : `Pace ${Math.round(f.projected)}%`;
  const head = T(12, 20, 14, title, C.ink2) + T(188, 20, 13, stale && f.level !== "good" ? `${dur(f.ageMs)} old` : `${dur(f.resetsAt - now)} left`, stale ? C.mute : C.ink2, "end");
  if (more) return seg(head + T(12, 46, 14, `${Math.round(f.used)}% used`) + T(188, 46, 14, f.projected === undefined ? "" : `${Math.round(f.projected)}% by reset`, C.ink2, "end") +
    T(12, 66, 13, `Resets ${new Date(f.resetsAt).toLocaleString("en-GB", { weekday: "short", hour: "2-digit", minute: "2-digit" })}`, C.ink2) + T(12, 86, 13, f.hitsAt ? `Full ${new Date(f.hitsAt).toLocaleString("en-GB", { weekday: "short", hour: "2-digit", minute: "2-digit" })}` : f.projected === undefined ? "Too early to forecast" : "Won't run out", C.ink) + mark);
  // Graph: usage across the whole window, solid = measured, dashed = forecast, top line = the limit.
  const X = 92, Y = 30, W = 96, H = 40, start = f.resetsAt - len, px = (t: number) => X + (Math.max(0, Math.min(1, (t - start) / len)) * W), py = (u: number) => Y + H - (Math.min(100, u) / 100) * H;
  const pts = [...f.points, { t: now, used: f.used }], line = pts.map((p, i) => `${i ? "L" : "M"}${px(p.t).toFixed(1)} ${py(p.used).toFixed(1)}`).join("");
  const endT = f.hitsAt ?? f.resetsAt, endU = f.hitsAt ? 100 : f.projected;
  const g = `<path d="M${X} ${Y}h${W}" stroke="${C.mute}" stroke-width="1" stroke-dasharray="2 3"/><path d="M${X} ${Y + H}h${W}" stroke="${C.track}" stroke-width="1"/>` +
    (endU === undefined ? "" : `<path d="M${px(now).toFixed(1)} ${py(f.used).toFixed(1)}L${px(endT).toFixed(1)} ${py(endU).toFixed(1)}" stroke="${C.ink2}" stroke-width="2" stroke-dasharray="4 4" fill="none"/>`) +
    `<path d="${line}" stroke="${col}" stroke-width="2" fill="none" stroke-linejoin="round"/><circle cx="${px(now).toFixed(1)}" cy="${py(f.used).toFixed(1)}" r="4" fill="${col}" stroke="${C.surface}" stroke-width="2"/>`;
  return seg(head + T(12, 62, 34, `${Math.round(f.used)}%`, C.ink, "start", 700) + g + mark + T(f.level === "good" ? 12 : 32, 86, 13, note, C.ink2) + meter(12, 92, 176, f.used, col));
}
export function resetAlert(title: string, off: boolean): string {
  const bg = off ? C.surface : C.good, fg = off ? C.good : "#ffffff";
  return wrap(200, 100, `<rect width="200" height="100" fill="${bg}"/>` + (off ? `<rect x="3" y="3" width="194" height="94" fill="none" stroke="${C.good}" stroke-width="4"/>` : "") +
    T(12, 24, 14, title, fg) + T(12, 58, 24, "Limit reset", fg, "start", 700) + T(12, 82, 13, "Push to dismiss", fg));
}
export function project(path: string | undefined): string {
  if (!path) return wrap(144, 144, `<rect width="144" height="144" fill="#0b0b0b"/>`);
  const ls = lines(path.split("/").pop() ?? path);
  return wrap(144, 144, `<rect width="144" height="144" fill="#1a1a19"/><rect x="3" y="3" width="138" height="138" fill="none" stroke="${C.accent}" stroke-width="3"/><path d="M26 22h18l6 7h24v22H26z" fill="${C.accent}"/>` +
    ls.map((l, i) => T(72, (ls.length > 1 ? 80 : 92) + i * 25, 22, l, C.ink, "middle", 700)).join("") + T(72, 131, 15, "Hold to resume", C.ink2, "middle"));
}
export const cancel = () => wrap(144, 144, `<rect width="144" height="144" fill="#2a2a28"/><path d="M52 42l20 20 20-20 8 8-20 20 20 20-8 8-20-20-20 20-8-8 20-20-20-20z" fill="${C.ink2}"/>` + T(72, 131, 18, "Cancel", C.ink2, "middle"));
export function page(p: number, pages: number, off: number, note?: string): string {
  return seg(T(12, 20, 14, "Cursor", C.ink2) + T(12, 42, 14, "Not set up", C.mute) +
    (note ? T(12, 68, 13, cut(note, 27), C.warning) : off ? `<path d="M0-8L9 8H-9z" fill="${C.warning}" transform="translate(21 64)"/>` + T(36, 69, 14, `${off} on other pages`) : "") +
    T(12, 90, 13, `Page ${p + 1} of ${pages}`, C.ink2));
}
