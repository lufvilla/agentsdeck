import type { Sample, Window } from "./types.ts";
export const LENGTH = { five: 5 * 3600e3, seven: 7 * 86400e3 };
export const KEEP = 14 * 86400e3;
export type Which = keyof typeof LENGTH;
export interface Forecast {
  used: number; resetsAt: number; ageMs: number; level: "good" | "warning" | "critical";
  projected?: number; hitsAt?: number; points: { t: number; used: number }[]; expired: boolean;
}
/** Usage only rises inside a window, so a lower reading is a stale session reporting late. */
function merge(prev: Window | undefined, next: Window | undefined): Window | undefined {
  if (!next) return prev;
  if (!prev || next.resetsAt > prev.resetsAt + 60e3) return next;
  if (next.resetsAt < prev.resetsAt - 60e3) return prev;
  return next.used >= prev.used ? next : prev;
}
/** What Quota keeps between restarts: readings, and which reset alerts were dismissed (by the reset time). */
export interface QuotaState { samples: Sample[]; dismissed: Partial<Record<Which, number>> }
export interface QuotaStore { load(): QuotaState; save(state: QuotaState): void }
const memory = (): QuotaStore => {
  let state: QuotaState = { samples: [], dismissed: {} };
  return { load: () => state, save: (s) => { state = s; } };
};
export class Quota {
  samples: Sample[];
  seen = 0;
  private store: QuotaStore;
  private dismissed: Partial<Record<Which, number>>;
  constructor(store: QuotaStore = memory()) {
    this.store = store;
    const s = store.load();
    this.samples = [...s.samples];
    this.dismissed = { ...s.dismissed };
    this.seen = this.samples.at(-1)?.t ?? 0;
  }
  private save() { this.store.save({ samples: this.samples, dismissed: this.dismissed }); }
  /** Returns true when history changed; it is saved then. */
  add(now: number, five?: Window, seven?: Window): boolean {
    if (!five && !seven) return false;
    this.seen = now;
    const p = this.samples.at(-1), s: Sample = { t: now, five: merge(p?.five, five), seven: merge(p?.seven, seven) };
    const same = (a?: Window, b?: Window) => a?.used === b?.used && a?.resetsAt === b?.resetsAt;
    if (p && same(p.five, s.five) && same(p.seven, s.seven) && now - p.t < 5 * 60e3) return false;
    this.samples.push(s);
    this.samples = this.samples.filter((x) => now - x.t < KEEP);
    this.save();
    return true;
  }
  /** A limit you had hit has reset, and no newer reading shows you've resumed. */
  resetAlert(which: Which, now: number): boolean {
    const w = this.samples.at(-1)?.[which];
    return !!w && w.used >= 99 && now >= w.resetsAt && now - w.resetsAt < 2 * 3600e3 && this.dismissed[which] !== w.resetsAt;
  }
  dismissReset(which: Which) {
    const w = this.samples.at(-1)?.[which];
    if (!w || this.dismissed[which] === w.resetsAt) return;
    this.dismissed[which] = w.resetsAt;
    this.save();
  }
  forecast(which: Which, now: number): Forecast | undefined {
    const cur = this.samples.at(-1)?.[which];
    if (!cur) return;
    const base = { resetsAt: cur.resetsAt, ageMs: now - this.seen };
    if (now >= cur.resetsAt) return { ...base, used: 0, level: "good", points: [], expired: true };
    const len = LENGTH[which], start = cur.resetsAt - len;
    const points = this.samples.filter((s) => s[which] && Math.abs(s[which]!.resetsAt - cur.resetsAt) < 60e3 && s.t >= start)
      .map((s) => ({ t: s.t, used: s[which]!.used }));
    const elapsed = now - start, left = cur.resetsAt - now;
    let projected: number | undefined, hitsAt: number | undefined;
    if (elapsed >= len * 0.05) { // too early in a window for a meaningful pace
      const recent = points.filter((p) => now - p.t <= len * 0.15), first = recent[0];
      // Recent pace if we have enough of it, otherwise the window's average.
      const rate = first && now - first.t >= len * 0.05 ? (cur.used - first.used) / (now - first.t) : cur.used / elapsed;
      projected = cur.used + rate * left;
      if (rate > 0 && projected >= 100) hitsAt = now + Math.max(0, 100 - cur.used) / rate;
    }
    const level = cur.used >= 90 ? "critical" : cur.used >= 70 || hitsAt !== undefined ? "warning" : "good";
    return { ...base, used: cur.used, projected, hitsAt, level, points, expired: false };
  }
}
